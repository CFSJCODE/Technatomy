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
 * O servidor mandou valores novos (a atualização depois de salvar, ou o perfil mudou por outro caminho).
 * Cada campo é decidido sozinho: o que a pessoa alterou aqui fica como ela deixou, e o que ela não tocou passa a
 * mostrar o valor novo. Assim o próximo envio continua levando só o que foi alterado neste formulário, e nunca
 * devolve ao servidor um valor antigo de um campo em que ninguém mexeu aqui.
 */
export function adoptIncoming(state: { saved: Saved; draft: Draft }, incoming: Saved): { saved: Saved; draft: Draft } {
  const mine = changesOf(state.draft, state.saved);
  const theirs = draftOf(incoming);
  return {
    saved: incoming,
    draft: {
      model: "model" in mine ? state.draft.model : theirs.model,
      effort: "effort" in mine ? state.draft.effort : theirs.effort,
      maxTokens: "maxTokens" in mine ? state.draft.maxTokens : theirs.maxTokens,
      enabled: "enabled" in mine ? state.draft.enabled : theirs.enabled,
    },
  };
}

/**
 * O estado de um cartão de perfil. Todas as passagens de um estado a outro ficam em `reduceCard`, que sempre parte
 * do estado atual: uma resposta que chega depois de uma atualização da página não consegue devolver ao cartão um
 * valor que ele tinha antes.
 */
export type Card = {
  /** Os últimos valores que chegaram do servidor com a página. */
  seen: Saved;
  /** O que o cartão sabe estar gravado: o que chegou, mais o que ele próprio salvou depois. */
  saved: Saved;
  draft: Draft;
  /** O que está sendo enviado agora, ou null quando não há envio em andamento. */
  sending: ProfilePatch | null;
  /** Como terminou o último envio; uma edição apaga. */
  result: { kind: "ok" } | { kind: "error"; text: string } | null;
  /** A pessoa pediu para salvar sem ter alterado nada. */
  nothingToSave: boolean;
  /** Os valores gravados mudaram por outro caminho enquanto havia alteração pendente neste cartão. */
  changedElsewhere: boolean;
};

export type CardAction =
  | { type: "edit"; part: Partial<Draft> }
  | { type: "incoming"; values: Saved }
  | { type: "nothing" }
  | { type: "send"; changes: ProfilePatch }
  | { type: "saved" }
  | { type: "failed"; text: string };

export const initCard = (values: Saved): Card => ({
  seen: values, saved: values, draft: draftOf(values), sending: null, result: null, nothingToSave: false, changedElsewhere: false,
});

const hasPending = (draft: Draft, saved: Saved): boolean => Object.keys(changesOf(draft, saved)).length > 0;

export function reduceCard(card: Card, action: CardAction): Card {
  switch (action.type) {
    case "edit": {
      const draft = { ...card.draft, ...action.part };
      return { ...card, draft, result: null, nothingToSave: false, changedElsewhere: card.changedElsewhere && hasPending(draft, card.saved) };
    }
    case "incoming": {
      if (sameValues(card.seen, action.values)) return card;
      // O que o servidor deveria ter pelo que este cartão sabe: o gravado, ou ele mais o próprio envio em andamento.
      // A atualização atrasada de um salvamento anterior traz exatamente o gravado: ninguém mais mexeu.
      const elsewhere = !sameValues(card.saved, action.values) && !sameValues({ ...card.saved, ...card.sending }, action.values);
      const { saved, draft } = adoptIncoming(card, action.values);
      const pending = hasPending(draft, saved);
      return {
        ...card, seen: action.values, saved, draft,
        // Um erro fala de uma alteração pendente: sem ela, não há mais o que ele diga.
        result: !pending && card.result?.kind === "error" ? null : card.result,
        changedElsewhere: pending && (elsewhere || card.changedElsewhere),
      };
    }
    case "nothing":
      return { ...card, nothingToSave: true };
    case "send":
      return { ...card, sending: action.changes, result: null, nothingToSave: false };
    case "saved":
      {
        // O aviso fala de uma alteração pendente em conflito: se o cartão ainda tem alguma depois do envio, ele fica.
        const savedNow = { ...card.saved, ...card.sending };
        return { ...card, saved: savedNow, sending: null, result: { kind: "ok" }, changedElsewhere: card.changedElsewhere && hasPending(card.draft, savedNow) };
      }
    case "failed":
      return { ...card, sending: null, result: { kind: "error", text: action.text } };
  }
}

/** O maior limite que o campo aceita: a faixa do perfil, ou o máximo de saída do modelo quando ele é menor. */
export const tokenCeiling = (model: AdminModel | undefined): number => Math.min(MAX_TOKENS, model?.maxOutputTokens ?? MAX_TOKENS);

export function tokensInRange(text: string, ceiling: number): boolean {
  const tokens = Number(text);
  return text.trim() !== "" && Number.isInteger(tokens) && tokens >= MIN_TOKENS && tokens <= ceiling;
}

/**
 * O teto que o campo do limite impõe no envio. O servidor só confere o limite contra o modelo quando um dos dois
 * muda; sem essa mudança o campo também não barra, e um perfil cujo limite gravado ficou acima do máximo do modelo
 * ainda pode ser desabilitado.
 */
export const ceilingToEnforce = (changes: ProfilePatch, ceiling: number): number | undefined =>
  "model" in changes || "maxTokens" in changes ? ceiling : undefined;

/** O limite gravado está acima do que o modelo gravado aceita, e o formulário não mexeu em nenhum dos dois. */
export const savedAboveCeiling = (changes: ProfilePatch, saved: Saved, ceiling: number): boolean =>
  ceilingToEnforce(changes, ceiling) === undefined && saved.maxTokens > ceiling;

/**
 * Quanto custam, em dólares, tantos tokens de saída pelo preço cadastrado, arredondado PARA CIMA ao centavo (o
 * valor nunca aparece menor do que é). Não é o teto de uma chamada: quando o modelo se recusa a responder e outro
 * responde no lugar, vale o preço do outro. A conta é feita em inteiros: o preço tem até 4 casas no banco, então
 * preço × 10⁴ é inteiro e tokens × preço × 10⁴ ÷ 10⁸ dá os centavos sem erro de ponto flutuante.
 */
export const outputCost = (tokens: number, outputPrice: number): number =>
  Math.ceil((tokens * Math.round(outputPrice * 1e4)) / 1e8) / 100;

/**
 * O que desabilitar um perfil causa para quem gera no Studio, que lista os perfis habilitados do menor limite de
 * tokens para o maior e já traz selecionado o padrão ou, com o padrão desabilitado, o primeiro dessa lista.
 */
export type DisableEffect = "none" | "no-profile-left" | "default-moves";

export function disableEffect(p: { enabled: boolean; isDefault: boolean; othersEnabled: boolean }): DisableEffect {
  if (p.enabled) return "none";
  if (!p.othersEnabled) return "no-profile-left";
  return p.isDefault ? "default-moves" : "none";
}

/**
 * O que impede a geração, olhando só a lista de perfis. Sem perfil cadastrado não há o que habilitar na tela: os
 * perfis iniciais vêm da carga de dados de referência, e o aviso precisa dizer isso em vez de "habilite um perfil".
 */
export type GenerationBlocker = "none" | "no-profiles" | "none-enabled";

export function generationBlocker(profiles: { enabled: boolean }[]): GenerationBlocker {
  if (profiles.length === 0) return "no-profiles";
  return profiles.some((p) => p.enabled) ? "none" : "none-enabled";
}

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
