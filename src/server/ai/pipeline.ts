/**
 * Pipeline de geração. Roda fora do ciclo de resposta HTTP: no worker dedicado (`npm run worker`) ou, em ambientes
 * serverless, dentro da função depois que a resposta já foi enviada (ver runner.ts). Não executa código gerado.
 *
 * Mapeamento das 18 etapas da diretiva (§9) — o que é feito pela IA (uma chamada estruturada)
 * e o que é determinístico:
 *   IA (1 chamada, schema TSF-G): 1 interpretar pedido · 2 identificar sistema · 3 subsistemas · 4 componentes
 *     · 5 hierarquia · 6 materiais · 7 conexões · 8 movimentos · 9 animações · 10 sequências · 11 nível científico
 *     · 12 premissas/incertezas.
 *   Código: 13 compilar/normalizar (compile.ts) · 14 validar estrutura+ciência (validate.ts) · 15 reparar com a IA
 *     se houver erros · 16 versionar · 17 registrar uso/custo · 18 disponibilizar ao visualizador.
 */
import { asSystem } from "../db";
import { DEFAULT_PROMPTS, PROMPT_KEYS, renderPrompt } from "@/ai/prompts";
import { compileGenerated, decompileScene } from "@/ai/compile";
import { estimateCostUsd } from "@/ai/models";
import { OUTPUT_CONVENTIONS, type GeneratedScene } from "@/ai/generation-schema";
import { validateScene, type Issue } from "@/scene/validate";
import { TechnatomyScene } from "@/scene/schema";
import { getAiSettings } from "./settings";
import { recordStep, type ClaimedJob } from "./jobs";
import { GenerationInterrupted, type Effort, type GenerationResult, type SceneGenerator, type Usage } from "./generator";
import { classifyApiError } from "./credentials";
import { redactSecrets } from "../crypto/vault";

export class PipelineError extends Error {
  constructor(message: string, public retryable = false) { super(message); }
}

interface Profile { id: string; name: string; enabled: boolean; model: string; effort: Effort; max_tokens: number }

async function loadPrompt(key: string): Promise<{ content: string; versionId: string | null }> {
  const [row] = await asSystem((tx) => tx<{ content: string; id: string }[]>`
    select v.content, v.id from prompt_templates t join prompt_versions v on v.id = t.active_version_id where t.key = ${key}`);
  if (row) return { content: row.content, versionId: row.id };
  const def = DEFAULT_PROMPTS[key];
  if (!def) throw new PipelineError(`Prompt ${key} ausente.`);
  return { content: def.content, versionId: null };
}

/**
 * Neutraliza tentativas de fechar a tag de dados e "sair" do bloco. Vale para o texto do usuário e também para o
 * que volta do modelo (cena anterior, mensagens do validador com nomes gerados): tudo isso é dado, não instrução.
 */
const fence = (s: string) => s.replace(/<\/?(descricao_do_usuario|alteracao_pedida|cena_atual|resposta_anterior|problemas)>/gi, "[tag removida]");

export interface RunOptions {
  /** Instante (epoch ms) em que a execução precisa ter terminado. Ausente = sem limite (worker dedicado). */
  deadline?: number;
}
/** Folga para compilar, validar e gravar depois da última chamada ao modelo. */
export const DEADLINE_MARGIN_MS = 12_000;
/** Abaixo disso não vale iniciar uma chamada: ela seria cortada antes de terminar e ainda assim cobrada. */
const MIN_CALL_MS = 25_000;
const OUT_OF_TIME = "A geração passou do tempo máximo deste ambiente. Use um perfil mais rápido ou peça menos detalhes.";

export async function runGeneration(job: ClaimedJob, makeGenerator: (settings: { timeoutMs: number; maxRetries: number }) => Promise<SceneGenerator>, opts: RunOptions = {}) {
  const settings = await asSystem(getAiSettings);
  const remaining = () => (opts.deadline === undefined ? Infinity : opts.deadline - Date.now() - DEADLINE_MARGIN_MS);

  const ctx = await recordStep(null, job.id, "context", async () => {
    // O pedido guarda só o identificador do perfil, sem chave estrangeira: até esta execução (uma geração pode ter
    // mais de uma) o perfil pode ter sido desabilitado ou removido. Quem gerou lê a mensagem: ela nunca mostra o
    // identificador, leva o nome enquanto o perfil existe e diz como ele está agora, sem dizer desde quando.
    const [profile] = await asSystem((tx) => tx<Profile[]>`select id, name, enabled, model, effort, max_tokens from generation_profiles where id = ${job.profile}`);
    if (!profile) throw new PipelineError("O perfil escolhido para esta geração não existe mais. Escolha outro perfil e gere de novo.");
    if (!profile.enabled) throw new PipelineError(`O perfil de geração "${profile.name}" está desabilitado. Escolha outro perfil e gere de novo.`);
    const [price] = await asSystem((tx) => tx<{ input: string; output: string }[]>`
      select input_usd_per_mtok::text as input, output_usd_per_mtok::text as output from ai_models where id = ${profile.model}`);
    let baseScene: TechnatomyScene | null = null;
    if (job.mode === "refine" && job.base_version_id) {
      const [v] = await asSystem((tx) => tx<{ tsf: unknown }[]>`select tsf from scene_versions where id = ${job.base_version_id}`);
      baseScene = TechnatomyScene.parse(v?.tsf);
    }
    const [system, task, repair] = await Promise.all([
      loadPrompt(PROMPT_KEYS.system), loadPrompt(job.mode === "refine" ? PROMPT_KEYS.refine : PROMPT_KEYS.create), loadPrompt(PROMPT_KEYS.repair),
    ]);
    return {
      value: { profile, price: price ? { input: Number(price.input), output: Number(price.output) } : null, baseScene, system, task, repair },
      detail: { profile: profile.id, model: profile.model, effort: profile.effort, promptVersions: [system.versionId, task.versionId] },
    };
  });

  const generator = await makeGenerator({ timeoutMs: Math.min(settings.timeoutMs, Math.max(remaining(), MIN_CALL_MS)), maxRetries: settings.maxRetries });
  // O prompt do banco define método e comportamento; a sintaxe de saída acompanha o schema e vem do código.
  // O texto é o mesmo em toda chamada, então o cache de prompt do system continua valendo.
  const system = `${ctx.system.content}\n\n${OUTPUT_CONVENTIONS}`;

  const call = async (step: string, user: string): Promise<GeneratedScene> =>
    recordStep(null, job.id, step, async () => {
      const budget = remaining();
      if (budget < MIN_CALL_MS) throw new PipelineError(OUT_OF_TIME);
      let r: GenerationResult;
      try {
        r = await generator.generate({ system, user, model: ctx.profile.model, effort: ctx.profile.effort, maxTokens: ctx.profile.max_tokens,
          ...(Number.isFinite(budget) ? { timeoutMs: budget } : {}) });
      } catch (e) {
        // Uma chamada cortada no meio já foi atendida e é cobrada: registra a entrada, que é o que dá para saber.
        const cut = e instanceof GenerationInterrupted ? e : null;
        const failure = classifyApiError(cut ? cut.original : e);
        if (cut?.partialUsage) {
          await logUsage(job, cut.servedModel ?? ctx.profile.model, cut.partialUsage, estimateCostUsd({ ...cut.partialUsage, output: 0 }, ctx.price), null, false,
            `${failure.message} Chamada interrompida: a saída já gerada também é cobrada e não entra nesta estimativa.`);
        } else {
          await logUsage(job, ctx.profile.model, null, 0, null, false, failure.message);
        }
        // Com prazo, repetir um pedido que estourou o tempo só gastaria de novo para estourar outra vez.
        if (failure.timedOut && opts.deadline !== undefined) throw new PipelineError(OUT_OF_TIME);
        throw new PipelineError(failure.message, failure.retryable);
      }
      const cost = estimateCostUsd(r.usage, ctx.price);
      await logUsage(job, r.servedModel, r.usage, cost, r.latencyMs, !!r.output, r.output ? null : r.formatError ?? `stop_reason=${r.stopReason}`);
      if (r.stopReason === "refusal") throw new PipelineError(`O modelo recusou este pedido (categoria: ${r.refusalCategory ?? "não informada"}). Reformule a descrição.`);
      if (r.stopReason === "max_tokens") throw new PipelineError("A cena excedeu o limite de tokens do perfil. Use um perfil com mais tokens ou peça menos detalhes.");
      if (!r.output) {
        throw new PipelineError(r.formatError
          ? `O modelo respondeu fora do formato da cena (${r.formatError}). Tente gerar de novo.`
          : `Resposta sem saída estruturada válida (stop_reason=${r.stopReason}).`);
      }
      return {
        value: r.output,
        detail: { model: r.servedModel, fallbackUsed: r.fallbackUsed, inputTokens: r.usage.input, outputTokens: r.usage.output, cacheRead: r.usage.cacheRead, costUsd: cost, latencyMs: r.latencyMs, components: r.output.components.length },
      };
    });

  const vars = {
    language: settings.language,
    profile: `${ctx.profile.id} (esforço ${ctx.profile.effort})`,
    prompt: fence(job.prompt),
    scene: ctx.baseScene ? fence(JSON.stringify(decompileScene(ctx.baseScene))) : "",
  };
  const firstCallAt = Date.now();
  let generated = await call("generate", renderPrompt(ctx.task.content, vars));
  const firstCallMs = Date.now() - firstCallAt;

  const sceneId = ctx.baseScene?.id ?? `p-${job.project_id.slice(0, 8)}`;
  const compileAndValidate = (g: GeneratedScene, step: string) =>
    recordStep(null, job.id, step, async () => {
      const { scene, report: compileReport } = compileGenerated(g, sceneId);
      const validation = validateScene(scene);
      const errors = validation.issues.filter((i) => i.severity === "error");
      return {
        value: { scene, validation, errors },
        status: errors.length ? "warning" : "ok",
        detail: { compile: compileReport, errors: errors.length, warnings: validation.issues.filter((i) => i.severity === "warning").length, stats: validation.stats },
      };
    });

  let result = await compileAndValidate(generated, "validate");
  for (let attempt = 1; result.errors.length && attempt <= settings.repairAttempts; attempt++) {
    // O reparo reenvia a cena inteira e costuma levar o mesmo tempo da primeira chamada: sem esse tempo, não começa.
    if (remaining() < Math.max(firstCallMs, MIN_CALL_MS)) {
      throw new PipelineError(`A cena gerada tinha erros de validação e não sobrou tempo para o reparo automático neste ambiente: ${result.errors.slice(0, 3).map((e) => e.message).join("; ")}`);
    }
    const issues = result.errors.slice(0, 40).map((i: Issue) => `- [${i.code}] ${i.path}: ${i.message}`).join("\n");
    const repairUser = `${renderPrompt(ctx.task.content, vars)}\n\n<resposta_anterior>\n${fence(JSON.stringify(generated))}\n</resposta_anterior>\n\n${renderPrompt(ctx.repair.content, { issues: fence(issues) })}`;
    generated = await call(`repair_${attempt}`, repairUser);
    result = await compileAndValidate(generated, `validate_${attempt + 1}`);
  }
  if (result.errors.length || !result.validation.scene) {
    throw new PipelineError(`A cena gerada não passou na validação: ${result.errors.slice(0, 3).map((e) => e.message).join("; ")}`);
  }

  return recordStep(null, job.id, "persist", async () => {
    const versionId = await asSystem(async (tx) => {
      const [{ next }] = (await tx<{ next: number }[]>`select coalesce(max(version), 0) + 1 as next from scene_versions where project_id = ${job.project_id}`) as unknown as [{ next: number }];
      const [v] = await tx<{ id: string }[]>`
        insert into scene_versions (project_id, version, tsf, validation, source, message, generation_job_id, created_by)
        values (${job.project_id}, ${next}, ${tx.json(result.validation.scene as never)}, ${tx.json({ issues: result.validation.issues, stats: result.validation.stats } as never)},
          'ai', ${job.prompt.slice(0, 200)}, ${job.id}, ${job.user_id})
        returning id`;
      await tx`update projects set current_version_id = ${v!.id}, updated_at = now(),
        title = case when title = 'Novo projeto' then ${result.validation.scene!.title} else title end,
        domain = ${result.validation.scene!.domain} where id = ${job.project_id}`;
      await tx`update generation_jobs set status = 'succeeded', result_version_id = ${v!.id}, finished_at = now(), error = null where id = ${job.id}`;
      return v!.id;
    });
    return { value: versionId, detail: { versionId } };
  });
}

async function logUsage(job: ClaimedJob, model: string, usage: Usage | null, cost: number, latencyMs: number | null, ok: boolean, error: string | null) {
  await asSystem((tx) => tx`insert into usage_events (user_id, job_id, kind, model, input_tokens, output_tokens, cache_read_tokens, cost_usd, latency_ms, ok, error)
    values (${job.user_id}, ${job.id}, ${job.mode === "refine" ? "refine" : "generation"}, ${model}, ${usage?.input ?? 0}, ${usage?.output ?? 0},
      ${usage?.cacheRead ?? 0}, ${cost}, ${latencyMs}, ${ok}, ${error ? redactSecrets(error).slice(0, 500) : null})`);
}

/** Finaliza um job que falhou: reenfileira se o erro é transitório e há tentativas, senão marca failed. */
export async function failJob(job: ClaimedJob, e: unknown) {
  const pe = e instanceof PipelineError ? e : new PipelineError("Erro interno no pipeline de geração.");
  if (!(e instanceof PipelineError)) console.error(JSON.stringify({ level: "error", job: job.id, error: redactSecrets(String(e instanceof Error ? e.stack : e)) }));
  await asSystem(async (tx) => {
    // Um projeto excluído durante a geração não volta para a fila: a nova tentativa gastaria outra chamada com ele.
    // (No contexto de sistema, sem o escopo de lixeira, um projeto excluído simplesmente não é encontrado.)
    const retry = pe.retryable && job.attempts < job.max_attempts
      && (await tx`select 1 from projects where id = ${job.project_id}`).length > 0;
    await tx`update generation_jobs set status = ${retry ? "queued" : "failed"}, locked_by = null, locked_at = null,
      error = ${redactSecrets(pe.message).slice(0, 500)}, finished_at = ${retry ? null : new Date()} where id = ${job.id}`;
  });
}
