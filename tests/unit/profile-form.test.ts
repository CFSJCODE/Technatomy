import { describe, expect, it } from "vitest";
import {
  MAX_TOKENS, MIN_TOKENS, adoptIncoming, callCostCeiling, changesOf, draftOf, modelOptions, sameValues, savedOf, tokenCeiling, tokensInRange,
  type Saved,
} from "@/lib/profile-form";
import type { AdminModel, AdminProfile } from "@/server/ai/profiles";

const profile: AdminProfile = {
  id: "balanced", name: "Equilibrado", description: "Padrão.", model: "claude-opus-5-5", effort: "medium", maxTokens: 32000, enabled: true,
};
const saved: Saved = { model: "claude-opus-5-5", effort: "medium", maxTokens: 32000, enabled: true };
const model = (over: Partial<AdminModel> = {}): AdminModel => ({
  id: "claude-opus-5-5", name: "Claude Opus 5.5", enabled: true, inputPrice: 4, outputPrice: 20, maxOutputTokens: null, ...over,
});

describe("o que o formulário de um perfil manda para o servidor", () => {
  it("parte dos quatro campos editáveis do perfil", () => {
    expect(savedOf(profile)).toEqual(saved);
    expect(draftOf(saved)).toEqual({ model: "claude-opus-5-5", effort: "medium", maxTokens: "32000", enabled: true });
  });

  it("um perfil recém-carregado não tem alteração", () => {
    expect(changesOf(draftOf(savedOf(profile)), savedOf(profile))).toEqual({});
  });

  it("manda só o campo que mudou", () => {
    expect(changesOf({ ...draftOf(saved), effort: "high" }, saved)).toEqual({ effort: "high" });
  });

  it("manda o limite como número", () => {
    expect(changesOf({ ...draftOf(saved), maxTokens: "20000" }, saved)).toEqual({ maxTokens: 20000 });
  });

  it("o mesmo limite escrito de outro jeito não é alteração", () => {
    expect(changesOf({ ...draftOf(saved), maxTokens: "32000.0" }, saved)).toEqual({});
  });

  it("um limite apagado conta como alteração pendente", () => {
    // Assim o envio passa pela validação do navegador em vez de responder "nada para salvar".
    expect(changesOf({ ...draftOf(saved), maxTokens: "" }, saved)).toHaveProperty("maxTokens");
  });

  it("manda todos os campos quando todos mudam", () => {
    expect(changesOf({ model: "claude-sonnet-5-5", effort: "low", maxTokens: "16000", enabled: false }, saved))
      .toEqual({ model: "claude-sonnet-5-5", effort: "low", maxTokens: 16000, enabled: false });
  });
});

describe("valores novos vindos do servidor", () => {
  const incoming: Saved = { ...saved, effort: "high", enabled: false };

  it("percebe a diferença em qualquer um dos quatro campos", () => {
    expect(sameValues(saved, { ...saved })).toBe(true);
    expect(sameValues(saved, { ...saved, model: "claude-sonnet-5-5" })).toBe(false);
    expect(sameValues(saved, { ...saved, effort: "high" })).toBe(false);
    expect(sameValues(saved, { ...saved, maxTokens: 16000 })).toBe(false);
    expect(sameValues(saved, { ...saved, enabled: false })).toBe(false);
  });

  it("sem alteração pendente, o formulário passa a mostrar os valores novos", () => {
    expect(adoptIncoming({ saved, draft: draftOf(saved) }, incoming)).toEqual({ saved: incoming, draft: draftOf(incoming) });
  });

  it("com alteração pendente, o rascunho fica como está e só o valor gravado muda", () => {
    const draft = { ...draftOf(saved), maxTokens: "20000" };
    expect(adoptIncoming({ saved, draft }, incoming)).toEqual({ saved: incoming, draft });
  });
});

describe("o limite de tokens que o campo aceita", () => {
  it("vai da faixa do perfil quando o modelo não tem máximo cadastrado", () => {
    expect(tokenCeiling(model())).toBe(MAX_TOKENS);
    expect(tokenCeiling(undefined)).toBe(MAX_TOKENS);
  });

  it("desce para o máximo do modelo quando ele é menor", () => {
    expect(tokenCeiling(model({ maxOutputTokens: 64000 }))).toBe(64000);
  });

  it("não passa da faixa do perfil quando o modelo aceita mais", () => {
    expect(tokenCeiling(model({ maxOutputTokens: 200000 }))).toBe(MAX_TOKENS);
  });

  it("aceita os dois extremos e recusa o que está fora, vazio ou fracionado", () => {
    expect(tokensInRange(String(MIN_TOKENS), 64000)).toBe(true);
    expect(tokensInRange("64000", 64000)).toBe(true);
    expect(tokensInRange(String(MIN_TOKENS - 1), 64000)).toBe(false);
    expect(tokensInRange("64001", 64000)).toBe(false);
    expect(tokensInRange("", 64000)).toBe(false);
    expect(tokensInRange("32000.5", 64000)).toBe(false);
  });
});

describe("quanto o limite representa em dólares por chamada", () => {
  it("multiplica os tokens pelo preço de saída por milhão", () => {
    expect(callCostCeiling(16000, 10)).toBe(0.16);
    expect(callCostCeiling(128000, 40)).toBe(5.12);
  });

  it("nunca arredonda para baixo: sobe para o centavo seguinte", () => {
    expect(callCostCeiling(12345, 10)).toBe(0.13); // US$ 0,12345
    expect(callCostCeiling(1024, 0.5)).toBe(0.01); // US$ 0,000512, nunca "US$ 0.00"
  });

  it("um valor exato em centavos não ganha um centavo por erro de ponto flutuante", () => {
    expect(callCostCeiling(7000, 10)).toBe(0.07); // 0.07 * 100 === 7.000000000000001
    expect(callCostCeiling(29000, 10)).toBe(0.29); // 0.29 * 100 === 28.999999999999996
  });

  it("respeita preços com frações de centavo por milhão", () => {
    expect(callCostCeiling(1_000_000 / 8, 0.0001 * 8)).toBe(0.01); // 125.000 tokens a US$ 0,0008: US$ 0,0001
  });
});

describe("as opções do campo Modelo", () => {
  const catalog = [
    model({ id: "claude-haiku-5-5", name: "Claude Haiku 5.5" }),
    model({ id: "claude-sonnet-5-5", name: "Claude Sonnet 5.5" }),
    model({ id: "claude-opus-5-5", name: "Claude Opus 5.5" }),
    model({ id: "claude-old", name: "Claude Antigo", enabled: false }),
  ];

  it("lista os modelos habilitados pelo nome, na ordem recebida", () => {
    expect(modelOptions(catalog, "claude-opus-5-5", "claude-opus-5-5")).toEqual([
      { id: "claude-haiku-5-5", label: "Claude Haiku 5.5" },
      { id: "claude-sonnet-5-5", label: "Claude Sonnet 5.5" },
      { id: "claude-opus-5-5", label: "Claude Opus 5.5" },
    ]);
  });

  it("mantém na lista, marcado, o modelo gravado que foi desabilitado", () => {
    expect(modelOptions(catalog, "claude-old", "claude-old")).toContainEqual({ id: "claude-old", label: "Claude Antigo (desabilitado)" });
  });

  it("mantém na lista, marcado, o modelo escolhido no rascunho que foi desabilitado depois", () => {
    expect(modelOptions(catalog, "claude-opus-5-5", "claude-old")).toContainEqual({ id: "claude-old", label: "Claude Antigo (desabilitado)" });
  });

  it("mostra pelo identificador, no fim e marcado, o modelo gravado que saiu do catálogo", () => {
    const options = modelOptions(catalog, "claude-gone", "claude-gone");
    expect(options.at(-1)).toEqual({ id: "claude-gone", label: "claude-gone (fora do catálogo)" });
    expect(options).toHaveLength(4);
  });
});
