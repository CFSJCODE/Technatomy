import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { GeneratedScene } from "@/ai/generation-schema";
import { supportsServerFallback } from "@/ai/models";

export type Effort = "low" | "medium" | "high" | "xhigh" | "max";

export interface GenerationRequest {
  system: string; user: string; model: string; effort: Effort; maxTokens: number;
  /** Prazo rígido desta chamada (ms). Usado quando a execução tem tempo máximo, como numa função serverless. */
  timeoutMs?: number;
}
export interface GenerationResult {
  output: GeneratedScene | null;
  stopReason: string | null;
  refusalCategory: string | null;
  servedModel: string;
  fallbackUsed: boolean;
  usage: { input: number; output: number; cacheRead: number };
  latencyMs: number;
}

/** Fronteira de provedor: o pipeline não conhece o SDK (permite outro provedor ou um worker dedicado — estratégia C). */
export interface SceneGenerator { generate(req: GenerationRequest): Promise<GenerationResult> }

/**
 * Implementação real com a API da Anthropic:
 *  - saída estruturada (output_config.format) validada pelo SDK contra o Zod do TSF-G;
 *  - streaming + finalMessage() (respostas longas sem estourar timeout HTTP);
 *  - pensamento adaptativo (padrão nos modelos atuais) com esforço vindo do perfil;
 *  - fallback de recusa no servidor ("default") nos modelos que suportam — habilitado por padrão;
 *  - cache de prompt no system (estável entre gerações).
 */
export class AnthropicSceneGenerator implements SceneGenerator {
  private client: Anthropic;
  constructor(apiKey: string, opts: { timeoutMs: number; maxRetries: number }) {
    this.client = new Anthropic({ apiKey, timeout: opts.timeoutMs, maxRetries: opts.maxRetries });
  }

  async generate(req: GenerationRequest): Promise<GenerationResult> {
    const t0 = Date.now();
    const fallback = supportsServerFallback(req.model);
    const stream = this.client.beta.messages.stream({
      model: req.model,
      max_tokens: req.maxTokens,
      thinking: { type: "adaptive" },
      output_config: { effort: req.effort, format: betaZodOutputFormat(GeneratedScene) },
      system: [{ type: "text", text: req.system, cache_control: { type: "ephemeral" } }],
      messages: [{ role: "user", content: req.user }],
      ...(fallback ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const } : {}),
      // O `timeout` do cliente não cobre o corpo de um stream; o prazo total precisa de um sinal de aborto.
    }, req.timeoutMs ? { signal: AbortSignal.timeout(req.timeoutMs) } : undefined);
    const msg = await stream.finalMessage();
    const fallbackUsed = (msg.usage.iterations ?? []).some((it) => (it as { type?: string }).type === "fallback_message");
    return {
      output: msg.stop_reason === "end_turn" ? (msg.parsed_output ?? null) : null,
      stopReason: msg.stop_reason,
      refusalCategory: msg.stop_reason === "refusal" ? (msg.stop_details?.category ?? null) : null,
      servedModel: msg.model,
      fallbackUsed,
      usage: { input: msg.usage.input_tokens + (msg.usage.cache_creation_input_tokens ?? 0), output: msg.usage.output_tokens, cacheRead: msg.usage.cache_read_input_tokens ?? 0 },
      latencyMs: Date.now() - t0,
    };
  }
}
