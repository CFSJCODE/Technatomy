import { describe, expect, it } from "vitest";
import {
  MAX_TOKENS, MIN_TOKENS, adoptIncoming, ceilingToEnforce, changesOf, disableEffect, draftOf, generationBlocker, initCard, modelOptions,
  outputCost, reduceCard, sameValues, savedAboveCeiling, savedOf, tokenCeiling, tokensInRange,
  type Card, type CardAction, type Saved,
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

  it("com alteração pendente, fica só o campo alterado aqui; os outros passam a mostrar os valores novos", () => {
    const draft = { ...draftOf(saved), maxTokens: "20000" };
    expect(adoptIncoming({ saved, draft }, incoming)).toEqual({
      saved: incoming,
      draft: { model: "claude-opus-5-5", effort: "high", maxTokens: "20000", enabled: false },
    });
  });

  it("depois de chegarem valores novos, continua indo para o servidor só o que foi alterado aqui", () => {
    // Outro administrador trocou o modelo, baixou o limite e desabilitou o perfil; aqui só o esforço tinha mudado.
    const next = adoptIncoming(
      { saved, draft: { ...draftOf(saved), effort: "high" } },
      { model: "claude-haiku-5-5", effort: "medium", maxTokens: 8000, enabled: false },
    );
    expect(changesOf(next.draft, next.saved)).toEqual({ effort: "high" });
  });

  it.each([
    ["model", { model: "claude-sonnet-5-5" }],
    ["effort", { effort: "low" }],
    ["maxTokens", { maxTokens: "20000" }],
    ["enabled", { enabled: false }],
  ] as const)("o campo %s alterado aqui fica, e os outros três seguem o servidor", (name, part) => {
    const theirs: Saved = { model: "claude-haiku-5-5", effort: "max", maxTokens: 8000, enabled: true };
    const next = adoptIncoming({ saved: { ...saved, enabled: true }, draft: { ...draftOf(saved), ...part } }, theirs);
    expect(next.draft).toEqual({ ...draftOf(theirs), ...part });
    expect(Object.keys(changesOf(next.draft, next.saved))).toEqual([name]);
  });

  it("um campo alterado aqui e também no servidor fica com o valor daqui", () => {
    const next = adoptIncoming({ saved, draft: { ...draftOf(saved), effort: "high" } }, { ...saved, effort: "low" });
    expect(next.draft.effort).toBe("high");
    expect(changesOf(next.draft, next.saved)).toEqual({ effort: "high" });
  });

  it("se o servidor passou a ter o valor digitado aqui, não sobra alteração pendente", () => {
    const next = adoptIncoming({ saved, draft: { ...draftOf(saved), maxTokens: "20000" } }, { ...saved, maxTokens: 20000 });
    expect(changesOf(next.draft, next.saved)).toEqual({});
  });

  it("um limite apagado aqui continua apagado", () => {
    const next = adoptIncoming({ saved, draft: { ...draftOf(saved), maxTokens: "" } }, { ...saved, maxTokens: 8000 });
    expect(next.draft.maxTokens).toBe("");
  });
});

describe("o cartão de um perfil, passo a passo", () => {
  const run = (...actions: CardAction[]): Card => actions.reduce(reduceCard, initCard(saved));
  const pending = (card: Card) => changesOf(card.draft, card.saved);
  const effortHigh: CardAction = { type: "edit", part: { effort: "high" } };
  const sendEffort: CardAction = { type: "send", changes: { effort: "high" } };

  it("começa mostrando o que está gravado, sem envio, sem mensagem e sem aviso", () => {
    expect(initCard(saved)).toEqual({
      seen: saved, saved, draft: draftOf(saved), sending: null, result: null, nothingToSave: false, changedElsewhere: false,
    });
  });

  it("uma edição muda o formulário e apaga a mensagem do envio anterior", () => {
    const card = run(effortHigh, sendEffort, { type: "saved" }, { type: "nothing" }, { type: "edit", part: { maxTokens: "20000" } });
    expect(card.draft).toEqual({ ...draftOf(saved), effort: "high", maxTokens: "20000" });
    expect(card.result).toBeNull();
    expect(card.nothingToSave).toBe(false);
  });

  it("um envio em andamento guarda o que foi mandado e apaga a mensagem anterior", () => {
    const card = run(effortHigh, sendEffort, { type: "failed", text: "Falha ao salvar." }, sendEffort);
    expect(card.sending).toEqual({ effort: "high" });
    expect(card.result).toBeNull();
  });

  it("um envio aceito passa a ser o valor gravado e deixa o cartão sem alteração pendente", () => {
    const card = run(effortHigh, sendEffort, { type: "saved" });
    expect(card.saved).toEqual({ ...saved, effort: "high" });
    expect(card.sending).toBeNull();
    expect(card.result).toEqual({ kind: "ok" });
    expect(pending(card)).toEqual({});
  });

  it("um envio recusado mantém o formulário e mostra o motivo", () => {
    const card = run(effortHigh, sendEffort, { type: "failed", text: "Modelo não cadastrado ou desabilitado." });
    expect(card.sending).toBeNull();
    expect(card.saved).toEqual(saved);
    expect(card.result).toEqual({ kind: "error", text: "Modelo não cadastrado ou desabilitado." });
    expect(pending(card)).toEqual({ effort: "high" });
  });

  it("o que foi editado durante o envio continua pendente depois dele", () => {
    const card = run(effortHigh, sendEffort, { type: "edit", part: { enabled: false } }, { type: "saved" });
    expect(card.saved).toEqual({ ...saved, effort: "high" });
    expect(pending(card)).toEqual({ enabled: false });
  });

  it("dois salvamentos seguidos, antes de a página atualizar, somam-se no valor gravado", () => {
    const card = run(
      effortHigh, sendEffort, { type: "saved" },
      { type: "edit", part: { maxTokens: "20000" } }, { type: "send", changes: { maxTokens: 20000 } }, { type: "saved" },
    );
    expect(card.saved).toEqual({ ...saved, effort: "high", maxTokens: 20000 });
    expect(pending(card)).toEqual({});
  });

  it("enviar sem nada alterado avisa que não há o que salvar e não apaga a confirmação do salvamento", () => {
    // Um clique duplo em Salvar: o segundo clique chega com o cartão já salvo.
    const card = run(effortHigh, sendEffort, { type: "saved" }, { type: "nothing" });
    expect(card.nothingToSave).toBe(true);
    expect(card.result).toEqual({ kind: "ok" });
  });

  it("valores iguais aos que já chegaram não mudam nada", () => {
    const card = run(effortHigh);
    expect(reduceCard(card, { type: "incoming", values: { ...saved } })).toBe(card);
  });

  it("valores novos sem alteração pendente passam a ser o que o cartão mostra, sem aviso", () => {
    const theirs: Saved = { ...saved, maxTokens: 8000, enabled: false };
    const card = run({ type: "incoming", values: theirs });
    expect(card).toEqual({ ...initCard(theirs) });
  });

  it("a atualização que vem depois do próprio salvamento mantém a confirmação e não acende o aviso", () => {
    const card = run(effortHigh, sendEffort, { type: "saved" }, { type: "incoming", values: { ...saved, effort: "high" } });
    expect(card.result).toEqual({ kind: "ok" });
    expect(card.changedElsewhere).toBe(false);
    expect(card.seen).toEqual({ ...saved, effort: "high" });
  });

  it("um salvamento que termina depois de chegarem valores novos não devolve valores antigos ao cartão", () => {
    // Durante o envio do esforço, outro administrador desabilitou o perfil e a atualização da página chegou antes da resposta.
    const afterCommit = run(effortHigh, sendEffort, { type: "incoming", values: { ...saved, effort: "high", enabled: false } }, { type: "saved" });
    expect(afterCommit.saved).toEqual({ ...saved, effort: "high", enabled: false });
    expect(afterCommit.draft.enabled).toBe(false);
    expect(pending(afterCommit)).toEqual({});

    // O mesmo, com a atualização lida antes de o próprio envio ser gravado.
    const beforeCommit = run(effortHigh, sendEffort, { type: "incoming", values: { ...saved, enabled: false } }, { type: "saved" });
    expect(beforeCommit.saved).toEqual({ ...saved, effort: "high", enabled: false });
    expect(pending(beforeCommit)).toEqual({});
  });

  it("valores gravados que mudam por outro caminho, com alteração pendente aqui, acendem o aviso", () => {
    const card = run({ type: "edit", part: { maxTokens: "20000" } }, { type: "incoming", values: { ...saved, enabled: false } });
    expect(card.changedElsewhere).toBe(true);
    expect(card.draft.enabled).toBe(false);
    expect(pending(card)).toEqual({ maxTokens: 20000 });
  });

  it("o próprio envio em andamento não conta como mudança por outro caminho", () => {
    const card = run(effortHigh, sendEffort, { type: "edit", part: { maxTokens: "20000" } }, { type: "incoming", values: { ...saved, effort: "high" } });
    expect(card.changedElsewhere).toBe(false);
    expect(pending(card)).toEqual({ maxTokens: 20000 });
  });

  it("uma mudança por outro caminho junto com o próprio envio acende o aviso", () => {
    const card = run(
      effortHigh, sendEffort, { type: "edit", part: { maxTokens: "20000" } },
      { type: "incoming", values: { ...saved, effort: "high", enabled: false } },
    );
    expect(card.changedElsewhere).toBe(true);
  });

  it("o aviso continua depois do envio que termina, enquanto outra alteração segue pendente", () => {
    // O aviso acendeu durante o envio do esforço; o limite digitado ainda não foi enviado e continua em conflito.
    const card = run(
      effortHigh, sendEffort, { type: "edit", part: { maxTokens: "20000" } },
      { type: "incoming", values: { ...saved, effort: "high", enabled: false } },
      { type: "saved" },
    );
    expect(pending(card)).toEqual({ maxTokens: 20000 });
    expect(card.changedElsewhere).toBe(true);
  });

  it("a atualização atrasada do primeiro de dois salvamentos seguidos não acende o aviso", () => {
    // A página ainda traz o esforço do primeiro envio quando o segundo já está a caminho: ninguém mais mexeu.
    const card = run(
      effortHigh, sendEffort, { type: "saved" },
      { type: "edit", part: { effort: "low" } }, { type: "send", changes: { effort: "low" } },
      { type: "incoming", values: { ...saved, effort: "high" } },
    );
    expect(card.changedElsewhere).toBe(false);
    expect(card.sending).toEqual({ effort: "low" });
  });

  it("o aviso continua enquanto a alteração pendente continua, e some quando o cartão salva", () => {
    const warned = run({ type: "edit", part: { maxTokens: "20000" } }, { type: "incoming", values: { ...saved, enabled: false } });
    const edited = reduceCard(warned, { type: "edit", part: { effort: "low" } });
    expect(edited.changedElsewhere).toBe(true);
    const sent = [{ type: "send", changes: pending(edited) }, { type: "saved" }] as CardAction[];
    expect(sent.reduce(reduceCard, edited).changedElsewhere).toBe(false);
  });

  it("o aviso some quando a alteração pendente é desfeita à mão", () => {
    const warned = run({ type: "edit", part: { maxTokens: "20000" } }, { type: "incoming", values: { ...saved, enabled: false } });
    const undone = reduceCard(warned, { type: "edit", part: { maxTokens: "32000" } });
    expect(pending(undone)).toEqual({});
    expect(undone.changedElsewhere).toBe(false);
    expect(reduceCard(undone, { type: "edit", part: { effort: "low" } }).changedElsewhere).toBe(false);
  });

  it("o aviso some quando os valores novos já trazem o que estava pendente", () => {
    const warned = run({ type: "edit", part: { maxTokens: "20000" } }, { type: "incoming", values: { ...saved, enabled: false } });
    const settled = reduceCard(warned, { type: "incoming", values: { ...saved, maxTokens: 20000, enabled: false } });
    expect(pending(settled)).toEqual({});
    expect(settled.changedElsewhere).toBe(false);
  });

  it("a mensagem de erro some quando os valores novos já trazem o que estava pendente", () => {
    // O pedido chegou ao servidor mas a resposta se perdeu: o cartão mostrou falha e a atualização seguinte trouxe o valor.
    const card = run(effortHigh, sendEffort, { type: "failed", text: "Falha ao salvar." }, { type: "incoming", values: { ...saved, effort: "high" } });
    expect(pending(card)).toEqual({});
    expect(card.result).toBeNull();
    expect(card.changedElsewhere).toBe(false);
  });

  it("a mensagem de erro continua enquanto a alteração recusada continua pendente", () => {
    const card = run(effortHigh, sendEffort, { type: "failed", text: "Falha ao salvar." }, { type: "incoming", values: { ...saved, enabled: false } });
    expect(card.result).toEqual({ kind: "error", text: "Falha ao salvar." });
    expect(card.changedElsewhere).toBe(true);
    expect(pending(card)).toEqual({ effort: "high" });
  });
});

describe("o limite de tokens que o campo aceita", () => {
  it("a faixa do perfil vai de 1.024 a 128.000, a mesma que a rota e a coluna do banco aceitam", () => {
    expect([MIN_TOKENS, MAX_TOKENS]).toEqual([1024, 128000]);
  });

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

describe("quando o campo do limite barra o envio", () => {
  // O servidor só confere o limite contra o modelo quando o limite ou o modelo mudam (updateProfile).
  it("não impõe o teto quando o limite e o modelo ficam como estão gravados", () => {
    expect(ceilingToEnforce({}, 64000)).toBeUndefined();
    expect(ceilingToEnforce({ enabled: false }, 64000)).toBeUndefined();
    expect(ceilingToEnforce({ effort: "high", enabled: false }, 64000)).toBeUndefined();
  });

  it("impõe o teto quando o limite muda", () => {
    expect(ceilingToEnforce({ maxTokens: 70000 }, 64000)).toBe(64000);
  });

  it("impõe o teto quando o modelo muda, mesmo com o limite intocado", () => {
    expect(ceilingToEnforce({ model: "claude-sonnet-5-5" }, 64000)).toBe(64000);
  });

  it("um perfil gravado acima do máximo do modelo ainda pode ser desabilitado", () => {
    const above: Saved = { ...saved, maxTokens: 128000 };
    const changes = changesOf({ ...draftOf(above), enabled: false }, above);
    expect(changes).toEqual({ enabled: false });
    expect(ceilingToEnforce(changes, tokenCeiling(model({ maxOutputTokens: 64000 })))).toBeUndefined();
  });
});

describe("um limite gravado acima do que o modelo aceita", () => {
  const above: Saved = { ...saved, maxTokens: 128000 };

  it("é apontado enquanto o limite e o modelo ficam como estão gravados", () => {
    expect(savedAboveCeiling({}, above, 64000)).toBe(true);
    expect(savedAboveCeiling({ enabled: false }, above, 64000)).toBe(true);
  });

  it("deixa de ser apontado quando o limite ou o modelo mudam: aí o próprio campo confere o teto", () => {
    expect(savedAboveCeiling({ maxTokens: 60000 }, above, 64000)).toBe(false);
    expect(savedAboveCeiling({ model: "claude-sonnet-5-5" }, above, 64000)).toBe(false);
  });

  it("não é apontado quando o limite gravado cabe no teto, inclusive no próprio teto", () => {
    expect(savedAboveCeiling({}, saved, 64000)).toBe(false);
    expect(savedAboveCeiling({}, { ...saved, maxTokens: 64000 }, 64000)).toBe(false);
  });
});

describe("o que desabilitar um perfil causa no Studio", () => {
  it("nada, enquanto o perfil está habilitado", () => {
    expect(disableEffect({ enabled: true, isDefault: true, othersEnabled: false })).toBe("none");
    expect(disableEffect({ enabled: true, isDefault: false, othersEnabled: true })).toBe("none");
  });

  it("nada além de sair da lista, quando não é o padrão e há outro perfil habilitado", () => {
    expect(disableEffect({ enabled: false, isDefault: false, othersEnabled: true })).toBe("none");
  });

  it("o perfil padrão desabilitado passa a escolha para outro perfil habilitado", () => {
    expect(disableEffect({ enabled: false, isDefault: true, othersEnabled: true })).toBe("default-moves");
  });

  it("sem outro perfil habilitado não sobra perfil para gerar, seja ele o padrão ou não", () => {
    expect(disableEffect({ enabled: false, isDefault: false, othersEnabled: false })).toBe("no-profile-left");
    expect(disableEffect({ enabled: false, isDefault: true, othersEnabled: false })).toBe("no-profile-left");
  });
});

describe("o que impede a geração, olhando só a lista de perfis", () => {
  it("sem nenhum perfil cadastrado, o motivo é a falta de cadastro", () => {
    expect(generationBlocker([])).toBe("no-profiles");
  });

  it("com perfis cadastrados e nenhum habilitado, o motivo é não haver perfil habilitado", () => {
    expect(generationBlocker([{ enabled: false }, { enabled: false }])).toBe("none-enabled");
  });

  it("com pelo menos um perfil habilitado, nada impede", () => {
    expect(generationBlocker([{ enabled: false }, { enabled: true }])).toBe("none");
  });
});

describe("quanto custam, em dólares, tantos tokens de saída pelo preço cadastrado", () => {
  it("multiplica os tokens pelo preço de saída por milhão", () => {
    expect(outputCost(16000, 10)).toBe(0.16);
    expect(outputCost(128000, 40)).toBe(5.12);
  });

  it("nunca arredonda para baixo: sobe para o centavo seguinte", () => {
    expect(outputCost(12345, 10)).toBe(0.13); // US$ 0,12345
    expect(outputCost(1024, 0.5)).toBe(0.01); // US$ 0,000512, nunca "US$ 0.00"
  });

  it("um valor exato em centavos não ganha um centavo por erro de ponto flutuante", () => {
    expect(outputCost(7000, 10)).toBe(0.07); // 0.07 * 100 === 7.000000000000001
    expect(outputCost(29000, 10)).toBe(0.29); // 0.29 * 100 === 28.999999999999996
  });

  it("respeita preços com frações de centavo por milhão", () => {
    expect(outputCost(1_000_000 / 8, 0.0001 * 8)).toBe(0.01); // 125.000 tokens a US$ 0,0008: US$ 0,0001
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

  // Sem botão de descartar, a lista é o único caminho de volta ao modelo gravado depois de escolher outro.
  it("o modelo gravado que foi desabilitado continua na lista depois que o formulário escolhe outro", () => {
    expect(modelOptions(catalog, "claude-old", "claude-opus-5-5")).toContainEqual({ id: "claude-old", label: "Claude Antigo (desabilitado)" });
  });

  it("o modelo gravado que saiu do catálogo continua no fim da lista depois que o formulário escolhe outro", () => {
    expect(modelOptions(catalog, "claude-gone", "claude-opus-5-5").at(-1)).toEqual({ id: "claude-gone", label: "claude-gone (fora do catálogo)" });
  });
});
