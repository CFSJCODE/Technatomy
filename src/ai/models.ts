/**
 * Catálogo-semente de modelos (preços públicos da Anthropic, cache de 2026-11-03, USD por milhão de tokens).
 * É só o ponto de partida: o /admin sincroniza a lista real pela Models API (limites de contexto/saída)
 * e o administrador pode corrigir preços. Nunca dependa deste arquivo para saber o que a conta acessa.
 */
export interface ModelSeed { id: string; displayName: string; input: number; output: number; serverFallback: boolean }

export const MODEL_SEED: ModelSeed[] = [
  { id: "claude-opus-5-5", displayName: "Claude Opus 5.5", input: 4, output: 20, serverFallback: true },
  { id: "claude-sonnet-5-5", displayName: "Claude Sonnet 5.5", input: 2, output: 10, serverFallback: true },
  { id: "claude-haiku-5-5", displayName: "Claude Haiku 5.5", input: 0.1, output: 0.5, serverFallback: false },
  { id: "claude-fable-5-2", displayName: "Claude Fable 5.2", input: 8, output: 40, serverFallback: true },
];

/** Modelos com fallback de recusa no servidor (beta server-side-fallback-2026-07-01, forma "default"). */
export const supportsServerFallback = (model: string) =>
  MODEL_SEED.find((m) => m.id === model)?.serverFallback ?? false;

export function estimateCostUsd(usage: { input: number; output: number; cacheRead?: number }, price: { input: number; output: number } | null): number {
  if (!price) return 0;
  // leitura de cache custa ~10% da entrada; quando o preço exato de cache não está cadastrado usamos essa razão
  const cache = (usage.cacheRead ?? 0) * price.input * 0.1;
  return (usage.input * price.input + usage.output * price.output + cache) / 1_000_000;
}
