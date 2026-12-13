/**
 * Onde as gerações rodam.
 *  - "worker": processo dedicado (`npm run worker`), sem limite de tempo. Padrão fora do Vercel.
 *  - "inline": dentro da própria função que recebeu o pedido, depois que a resposta foi enviada (after()).
 *    Padrão no Vercel, onde não existe processo de longa duração. O limite é o maxDuration da rota.
 *
 * after() é de melhor esforço: não repete e morre com a função. Por isso o estado fica todo no banco
 * (generation_jobs) e a consulta de status volta a disparar o executor se o job estiver parado.
 */
import { after } from "next/server";
import { asSystem } from "../db";
import { claimNextJob, recoverStaleJobs } from "./jobs";
import { runGeneration, failJob, PipelineError, DEADLINE_MARGIN_MS } from "./pipeline";
import { getActiveApiKey } from "./credentials";
import { AnthropicSceneGenerator, type SceneGenerator } from "./generator";
import { getAiSettings } from "./settings";

export type RunnerMode = "inline" | "worker";

export function runnerMode(): RunnerMode {
  const v = process.env.TECHNATOMY_JOB_RUNNER;
  if (v === "inline" || v === "worker") return v;
  return process.env.VERCEL ? "inline" : "worker";
}

/** maxDuration (s) das rotas que podem hospedar uma geração. Precisa ser um literal em cada rota; este é o valor de referência. */
export const INLINE_MAX_DURATION_S = 300;
/** Tempo de trabalho de uma execução: sobra margem para gravar o resultado antes do corte da plataforma. */
const INLINE_BUDGET_MS = 270_000;
/**
 * Quanto tempo as chamadas ao modelo de uma geração têm, somadas, neste ambiente, em segundos (a primeira pode
 * usar tudo; um reparo só começa com o que sobrar). null quando não há limite (worker dedicado).
 */
export const callTimeLimitSeconds = (): number | null =>
  runnerMode() === "inline" ? Math.floor((INLINE_BUDGET_MS - DEADLINE_MARGIN_MS) / 1000) : null;
/** Um job "running" há mais tempo que o maxDuration pertence a uma função que já foi encerrada. */
export const INLINE_STALE_SECONDS = INLINE_MAX_DURATION_S + 30;

export type MakeGenerator = (opts: { timeoutMs: number; maxRetries: number }) => Promise<SceneGenerator>;

const anthropicGenerator: MakeGenerator = async (opts) => {
  const cred = await getActiveApiKey();
  if (!cred) throw new PipelineError("Nenhuma chave da API da Anthropic está cadastrada. Um administrador precisa cadastrá-la em /admin.");
  return new AnthropicSceneGenerator(cred.apiKey, opts);
};

/**
 * Processa no máximo um job da fila dentro do orçamento de tempo.
 * Devolve o id do job processado (com sucesso ou falha registrada) ou null se não havia o que fazer.
 */
export async function drainOne(makeGenerator: MakeGenerator = anthropicGenerator, budgetMs = INLINE_BUDGET_MS): Promise<string | null> {
  const deadline = Date.now() + budgetMs;
  await recoverStaleJobs(INLINE_STALE_SECONDS);
  const { maxConcurrentJobs } = await asSystem(getAiSettings);
  const job = await claimNextJob(`inline:${process.env.VERCEL_DEPLOYMENT_ID ?? process.pid}`, maxConcurrentJobs);
  if (!job) return null;
  try {
    // Sem as novas tentativas automáticas do SDK: cada uma recomeça o relógio e estouraria o tempo desta função.
    // Erros transitórios devolvem o job à fila (failJob) e a próxima consulta de status dispara outra execução.
    await runGeneration(job, (o) => makeGenerator({ ...o, maxRetries: 0 }), { deadline });
  } catch (e) {
    await failJob(job, e);
  }
  return job.id;
}

/** Agenda o processamento da fila para depois da resposta. Não faz nada no modo "worker". */
export function kickInlineRunner() {
  if (runnerMode() !== "inline") return;
  after(async () => {
    try {
      await drainOne();
    } catch (e) {
      console.error(JSON.stringify({ level: "error", msg: "runner.inline", error: e instanceof Error ? e.message : String(e) }));
    }
  });
}
