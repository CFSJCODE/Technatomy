import type { AdminModel, AdminProfile, ProfilePatch } from "@/server/ai/profiles";

/** Faixa que o banco e a rota aceitam para o limite de tokens de um perfil. */
export const MIN_TOKENS = 1024;
export const MAX_TOKENS = 128_000;

/** Os quatro campos de um perfil que o Control Center edita, como estão gravados. */
export type Saved = Pick<AdminProfile, "model" | "effort" | "maxTokens" | "enabled">;
/** Os mesmos campos como estão no formulário: o limite é o texto digitado. */
export type Draft = Omit<Saved, "maxTokens"> & { maxTokens: string };

export const savedOf = (p: AdminProfile): Saved => ({ model: p.model, effort: p.effort, maxTokens: p.maxTokens, enabled: p.enabled });
export const draftOf = (s: Saved): Draft => ({ ...s, maxTokens: String(s.maxTokens) });
export const sameValues = (a: Saved, b: Saved): boolean =>
  a.model === b.model && a.effort === b.effort && a.maxTokens === b.maxTokens && a.enabled === b.enabled;

/** Só o que difere do que está gravado: é isso, e nada mais, que vai para o servidor. */
export function changesOf(draft: Draft, saved: Saved): ProfilePatch {
  const patch: ProfilePatch = {};
  if (draft.model !== saved.model) patch.model = draft.model;
  if (draft.effort !== saved.effort) patch.effort = draft.effort;
  // Um limite apagado é uma alteração pendente: o envio passa pela validação do campo em vez de "nada para salvar".
  if (draft.maxTokens.trim() === "" || Number(draft.maxTokens) !== saved.maxTokens) patch.maxTokens = Number(draft.maxTokens);
  if (draft.enabled !== saved.enabled) patch.enabled = draft.enabled;
  return patch;
}

/**
 * O servidor mandou valores novos (a atualização depois de salvar, ou outro administrador mudou o perfil).
 * Sem alteração pendente o formulário passa a mostrá-los; com alteração pendente, o rascunho fica como está.
 */
export function adoptIncoming(state: { saved: Saved; draft: Draft }, incoming: Saved): { saved: Saved; draft: Draft } {
  const pristine = Object.keys(changesOf(state.draft, state.saved)).length === 0;
  return { saved: incoming, draft: pristine ? draftOf(incoming) : state.draft };
}

/** O maior limite que o campo aceita: a faixa do perfil, ou o máximo de saída do modelo quando ele é menor. */
export const tokenCeiling = (model: AdminModel | undefined): number => Math.min(MAX_TOKENS, model?.maxOutputTokens ?? MAX_TOKENS);

export function tokensInRange(text: string, ceiling: number): boolean {
  const tokens = Number(text);
  return text.trim() !== "" && Number.isInteger(tokens) && tokens >= MIN_TOKENS && tokens <= ceiling;
}

/**
 * Quanto custa, em dólares, a saída de UMA chamada que usa o limite inteiro, arredondado PARA CIMA ao centavo
 * (um teto nunca aparece menor do que é). A conta é feita em inteiros: o preço tem até 4 casas no banco, então
 * preço × 10⁴ é inteiro e tokens × preço × 10⁴ ÷ 10⁸ dá os centavos sem erro de ponto flutuante.
 */
export const callCostCeiling = (tokens: number, outputPrice: number): number =>
  Math.ceil((tokens * Math.round(outputPrice * 1e4)) / 1e8) / 100;

/**
 * As opções do campo Modelo: os modelos habilitados, mais o modelo que o perfil usa (o gravado ou o escolhido no
 * formulário) mesmo desabilitado ou fora do catálogo, com a marca que diz por que ele ainda está na lista.
 */
export function modelOptions(models: AdminModel[], saved: string, draft: string): { id: string; label: string }[] {
  const inUse = new Set([saved, draft]);
  const known = models.filter((m) => m.enabled || inUse.has(m.id)).map((m) => ({ id: m.id, label: m.enabled ? m.name : `${m.name} (desabilitado)` }));
  const gone = [...inUse].filter((id) => !models.some((m) => m.id === id)).map((id) => ({ id, label: `${id} (fora do catálogo)` }));
  return [...known, ...gone];
}
