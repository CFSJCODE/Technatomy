import type Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { GeneratedScene, parseGeneratedScene } from "@/ai/generation-schema";
import { supportsServerFallback } from "@/ai/models";
import { anthropicClient, type ClientOptions } from "./client";

export type Effort = "low" | "medium" | "high" | "xhigh" | "max";

export interface GenerationRequest {
  system: string; user: string; model: string; effort: Effort; maxTokens: number;
  /** Prazo rígido desta chamada (ms). Usado quando a execução tem tempo máximo, como numa função serverless. */
  timeoutMs?: number;
}
export interface Usage { input: number; output: number; cacheRead: number }
export interface GenerationResult {
  output: GeneratedScene | null;
  /** Preenchido quando a resposta terminou normalmente mas não serve como cena (JSON incompleto, campo fora do schema). */
  formatError: string | null;
  stopReason: string | null;
  refusalCategory: string | null;
  servedModel: string;
  fallbackUsed: boolean;
  usage: Usage;
  latencyMs: number;
}

/**
 * Chamada cortada antes do fim (prazo, queda de conexão). O que já foi processado é cobrado, então o erro leva
 * o consumo que dá para conhecer: a entrada, informada no início do stream. A saída parcial não é informada.
 */
export class GenerationInterrupted extends Error {
  constructor(public readonly original: unknown, public readonly partialUsage: Usage | null, public readonly servedModel: string | null) {
    super("Chamada ao modelo interrompida.");
    this.name = "GenerationInterrupted";
  }
}

/** Fronteira de provedor: o pipeline não conhece o SDK (permite outro provedor ou um worker dedicado — estratégia C). */
export interface SceneGenerator { generate(req: GenerationRequest): Promise<GenerationResult> }

let cachedFormat: { type: "json_schema"; schema: Record<string, unknown> } | undefined;
/**
 * Formato enviado em output_config.format. O helper do SDK entra só para converter Zod no dialeto de JSON Schema
 * que a API aceita. O `parse` que ele devolve fica de fora de propósito: com ele, o stream do SDK valida cada
 * bloco de texto e LANÇA quando o texto não é a cena completa — resposta cortada por max_tokens, recusa em texto
 * livre ou o trecho parcial que antecede um fallback. O erro chegaria sem stop_reason e sem contagem de tokens,
 * e uma chamada cobrada apareceria com custo zero. Aqui lemos stop_reason primeiro e validamos por conta própria.
 */
export function sceneOutputFormat() {
  return (cachedFormat ??= { type: "json_schema", schema: dropSafeIntegerNote({ ...betaZodOutputFormat(GeneratedScene).schema }) as Record<string, unknown> });
}

/**
 * O Zod descreve todo inteiro com os limites de "inteiro seguro" do JavaScript; a API não aceita limites numéricos
 * e o SDK os despeja no fim da descrição do campo, onde o modelo leria um intervalo sem sentido para "ordem de
 * desmontagem". Removemos só essa anotação; qualquer outra restrição movida para a descrição continua lá.
 */
const SAFE_INTEGER_NOTE = /(?:\n\n)?\{minimum: -9007199254740991, maximum: 9007199254740991\}$/;
function dropSafeIntegerNote(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(dropSafeIntegerNote);
  if (!node || typeof node !== "object") return node;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(node)) {
    if (k === "description" && typeof v === "string") {
      const clean = v.replace(SAFE_INTEGER_NOTE, "");
      if (clean) out[k] = clean;
    } else out[k] = dropSafeIntegerNote(v);
  }
  return out;
}

type Block = { type: string; text?: string };
/**
 * Textos candidatos a conter a cena. Sem fallback há um só. Depois de um fallback no meio da resposta o
 * conteúdo fica [texto parcial, bloco "fallback", texto do modelo substituto]; o substituto pode ter recomeçado
 * a resposta ou continuado o texto parcial, então tentamos as duas leituras.
 */
export function candidateTexts(content: readonly Block[]): string[] {
  const text = (blocks: readonly Block[]) => blocks.flatMap((b) => (b.type === "text" && b.text ? [b.text] : [])).join("");
  const lastFallback = content.map((b) => b.type).lastIndexOf("fallback");
  const all = text(content);
  if (lastFallback < 0) return [all];
  const tail = text(content.slice(lastFallback + 1));
  return tail === all ? [all] : [tail, all];
}

export type GeneratorOptions = ClientOptions;

/**
 * Implementação real com a API da Anthropic:
 *  - saída estruturada (output_config.format) com o schema do TSF-G, validada aqui depois de ler stop_reason;
 *  - streaming + finalMessage() (respostas longas sem estourar timeout HTTP);
 *  - pensamento adaptativo (padrão nos modelos atuais) com esforço vindo do perfil;
 *  - fallback de recusa no servidor ("default") nos modelos que suportam — habilitado por padrão;
 *  - cache de prompt no system (estável entre gerações).
 * Com fallback, `usage` cobre só a tentativa que respondeu (as recusadas ficam em usage.iterations): o custo
 * registrado é uma estimativa por baixo nesses casos.
 */
export class AnthropicSceneGenerator implements SceneGenerator {
  private client: Anthropic;
  constructor(apiKey: string, opts: GeneratorOptions) {
    this.client = anthropicClient(apiKey, opts);
  }

  async generate(req: GenerationRequest): Promise<GenerationResult> {
    const t0 = Date.now();
    const fallback = supportsServerFallback(req.model);
    const stream = this.client.beta.messages.stream({
      model: req.model,
      max_tokens: req.maxTokens,
      thinking: { type: "adaptive" },
      output_config: { effort: req.effort, format: sceneOutputFormat() },
      system: [{ type: "text", text: req.system, cache_control: { type: "ephemeral" } }],
      messages: [{ role: "user", content: req.user }],
      ...(fallback ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const } : {}),
      // O `timeout` do cliente não cobre o corpo de um stream; o prazo total precisa de um sinal de aborto.
    }, req.timeoutMs ? { signal: AbortSignal.timeout(req.timeoutMs) } : undefined);

    const usageOf = (u: { input_tokens: number; output_tokens: number; cache_creation_input_tokens?: number | null; cache_read_input_tokens?: number | null }): Usage =>
      ({ input: u.input_tokens + (u.cache_creation_input_tokens ?? 0), output: u.output_tokens, cacheRead: u.cache_read_input_tokens ?? 0 });

    let msg: Awaited<ReturnType<typeof stream.finalMessage>>;
    try {
      msg = await stream.finalMessage();
    } catch (e) {
      const partial = stream.currentMessage;
      // Sem message_start a requisição nem chegou a ser atendida (401, 429, 400 de schema…): nada a contabilizar.
      if (!partial) throw e;
      throw new GenerationInterrupted(e, usageOf(partial.usage), partial.model);
    }

    let output: GeneratedScene | null = null;
    let formatError: string | null = null;
    if (msg.stop_reason === "end_turn") {
      for (const text of candidateTexts(msg.content)) {
        const parsed = parseGeneratedScene(text);
        if (parsed.ok) { output = parsed.scene; formatError = null; break; }
        formatError ??= parsed.error;
      }
    }
    const fallbackUsed = (msg.usage.iterations ?? []).some((it) => (it as { type?: string }).type === "fallback_message");
    return {
      output, formatError,
      stopReason: msg.stop_reason,
      refusalCategory: msg.stop_reason === "refusal" ? (msg.stop_details?.category ?? null) : null,
      servedModel: msg.model,
      fallbackUsed,
      usage: usageOf(msg.usage),
      latencyMs: Date.now() - t0,
    };
  }
}
