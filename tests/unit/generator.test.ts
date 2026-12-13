/**
 * Exercita o SDK da Anthropic de verdade contra um servidor local que imita a API (tests/support/fake-anthropic.ts).
 * Verifica o que a aplicação envia e como lê cada tipo de resposta. Não chama a Anthropic e não gasta créditos;
 * por isso mesmo não prova que a API real aceita a requisição.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AnthropicSceneGenerator, GenerationInterrupted, candidateTexts, type GenerationRequest } from "@/server/ai/generator";
import { ANTHROPIC_API_URL, anthropicClient } from "@/server/ai/client";
import { decompileScene } from "@/ai/compile";
import { bldcScene } from "@/scene/demos";
import { parseSceneOrThrow } from "@/scene/validate";
import { messageEvents, startFakeAnthropic, writeApiError, writeSse, type FakeAnthropic } from "../support/fake-anthropic";

const FAKE_KEY = `sk-ant-${"t".repeat(40)}`;
const scene = () => decompileScene(parseSceneOrThrow(bldcScene));
const sceneJson = () => JSON.stringify(scene());
const request = (over: Partial<GenerationRequest> = {}): GenerationRequest =>
  ({ system: "PROMPT DE SISTEMA", user: "motor BLDC", model: "claude-opus-5-5", effort: "medium", maxTokens: 32000, ...over });

let api: FakeAnthropic;
const generator = () => new AnthropicSceneGenerator(FAKE_KEY, { timeoutMs: 10_000, maxRetries: 0, baseURL: api.url });

beforeAll(async () => { api = await startFakeAnthropic(); });
afterAll(() => api.close());

describe("requisição enviada à API", () => {
  it("usa streaming, pensamento adaptativo, esforço do perfil, cache no system e saída estruturada sem campos proibidos", async () => {
    api.reply({ blocks: [{ type: "thinking" }, { type: "text", text: sceneJson() }], stopReason: "end_turn" });
    await generator().generate(request());
    const sent = api.requests.at(-1)!;

    expect(sent.method).toBe("POST");
    expect(sent.url).toBe("/v1/messages");
    // Nesta versão da API o SDK envia a chave como "Authorization: Bearer", não mais em "x-api-key".
    expect(sent.headers.authorization).toBe(`Bearer ${FAKE_KEY}`);
    expect(sent.headers["x-api-key"]).toBeUndefined();
    // Trava de segurança: se o SDK passar a usar outra versão da API, as regras do que ela aceita precisam ser relidas.
    expect(sent.headers["anthropic-version"]).toBe("2026-10-21");
    expect(sent.headers["anthropic-beta"]).toBe("server-side-fallback-2026-07-01");
    expect(sent.body).toMatchObject({
      model: "claude-opus-5-5", max_tokens: 32000, stream: true, fallbacks: "default",
      thinking: { type: "adaptive" },
      system: [{ type: "text", text: "PROMPT DE SISTEMA", cache_control: { type: "ephemeral" } }],
      messages: [{ role: "user", content: "motor BLDC" }],
    });
    expect(sent.body.output_config.effort).toBe("medium");
    expect(sent.body.output_config.format.type).toBe("json_schema");
    expect(Object.keys(sent.body.output_config.format).sort()).toEqual(["schema", "type"]);
    expect(sent.body.output_config.format.schema.required).toContain("components");
    // os modelos atuais recusam (400) amostragem manual, orçamento de pensamento e escolha forçada de ferramenta
    for (const banned of ["temperature", "top_p", "top_k", "tool_choice", "tools", "betas"]) expect(sent.body).not.toHaveProperty(banned);
    expect(sent.body.thinking).not.toHaveProperty("budget_tokens");
  });

  it("não pede fallback no servidor para um modelo que não o oferece", async () => {
    api.reply({ model: "claude-haiku-5-5", blocks: [{ type: "text", text: sceneJson() }], stopReason: "end_turn" });
    await generator().generate(request({ model: "claude-haiku-5-5", effort: "low" }));
    const sent = api.requests.at(-1)!;
    expect(sent.body).not.toHaveProperty("fallbacks");
    expect(sent.headers["anthropic-beta"] ?? "").not.toContain("server-side-fallback");
  });
});

describe("destino da chave", () => {
  it("vai só para a API da Anthropic, mesmo com ANTHROPIC_BASE_URL definida no ambiente", () => {
    const before = process.env.ANTHROPIC_BASE_URL;
    process.env.ANTHROPIC_BASE_URL = "http://127.0.0.1:9/desvio";
    try {
      expect(anthropicClient(FAKE_KEY, { timeoutMs: 1000, maxRetries: 0 }).baseURL).toBe(ANTHROPIC_API_URL);
      expect(ANTHROPIC_API_URL).toBe("https://api.anthropic.com");
    } finally {
      if (before === undefined) delete process.env.ANTHROPIC_BASE_URL; else process.env.ANTHROPIC_BASE_URL = before;
    }
  });
});

describe("leitura da resposta", () => {
  it("devolve a cena, o modelo que respondeu e o consumo informado pela API", async () => {
    api.reply({ blocks: [{ type: "thinking" }, { type: "text", text: sceneJson() }], stopReason: "end_turn", usage: { input: 900, cacheCreation: 300, cacheRead: 50, output: 4321 } });
    const r = await generator().generate(request());
    expect(r.output).toEqual(JSON.parse(sceneJson()));
    expect(r).toMatchObject({ formatError: null, stopReason: "end_turn", refusalCategory: null, servedModel: "claude-opus-5-5", fallbackUsed: false });
    expect(r.usage).toEqual({ input: 1200, output: 4321, cacheRead: 50 });   // escrita de cache conta como entrada
  });

  it("resposta cortada por max_tokens volta com stop_reason e consumo, sem lançar", async () => {
    api.reply({ blocks: [{ type: "text", text: sceneJson().slice(0, 2000) }], stopReason: "max_tokens", usage: { input: 1500, output: 32000 } });
    const r = await generator().generate(request());
    expect(r).toMatchObject({ output: null, formatError: null, stopReason: "max_tokens", usage: { input: 1500, output: 32000, cacheRead: 0 } });
  });

  it("recusa em texto livre volta com a categoria e o consumo, sem lançar", async () => {
    api.reply({ blocks: [{ type: "text", text: "Não posso ajudar com este pedido." }], stopReason: "refusal", refusalCategory: "cyber", usage: { input: 1500, output: 12 } });
    const r = await generator().generate(request());
    expect(r).toMatchObject({ output: null, formatError: null, stopReason: "refusal", refusalCategory: "cyber", usage: { input: 1500, output: 12 } });
  });

  it("recusa sem conteúdo e sem categoria também é lida", async () => {
    api.reply({ blocks: [], stopReason: "refusal", refusalCategory: null });
    expect(await generator().generate(request())).toMatchObject({ output: null, stopReason: "refusal", refusalCategory: null });
  });

  it("resposta completa mas fora do schema volta com o erro de formato e o consumo", async () => {
    const bad = scene() as any;
    bad.components[1].material = "unobtainium";
    api.reply({ blocks: [{ type: "text", text: JSON.stringify(bad) }], stopReason: "end_turn", usage: { output: 5000 } });
    const r = await generator().generate(request());
    expect(r.output).toBeNull();
    expect(r.formatError).toContain("components.1.material");
    expect(r.usage.output).toBe(5000);
  });

  it("aceita valor de enum com a caixa trocada", async () => {
    const odd = scene() as any;
    odd.components[1].material = "Aluminum";
    api.reply({ blocks: [{ type: "text", text: JSON.stringify(odd) }], stopReason: "end_turn" });
    const r = await generator().generate(request());
    expect(r.output?.components[1]!.material).toBe("aluminum");
  });

  const iterations = [{ type: "message", model: "claude-opus-5-5", input_tokens: 1200, output_tokens: 40 }, { type: "fallback_message", model: "claude-opus-4-8", input_tokens: 1200, output_tokens: 3400 }];

  it("fallback antes de qualquer saída: lê a cena do modelo substituto e sinaliza a troca", async () => {
    api.reply({ model: "claude-opus-4-8", iterations, stopReason: "end_turn", blocks: [{ type: "fallback", from: "claude-opus-5-5", to: "claude-opus-4-8" }, { type: "thinking" }, { type: "text", text: sceneJson() }] });
    const r = await generator().generate(request());
    expect(r.output?.components.length).toBe(scene().components.length);
    expect(r).toMatchObject({ fallbackUsed: true, servedModel: "claude-opus-4-8" });
  });

  it.each([
    ["recomeça a resposta", (json: string) => json],
    ["continua o texto parcial", (json: string) => json.slice(1500)],
  ])("fallback no meio da resposta em que o substituto %s", async (_name, tail) => {
    const json = sceneJson();
    api.reply({ model: "claude-opus-4-8", iterations, stopReason: "end_turn", blocks: [{ type: "text", text: json.slice(0, 1500) }, { type: "fallback", from: "claude-opus-5-5", to: "claude-opus-4-8" }, { type: "text", text: tail(json) }] });
    const r = await generator().generate(request());
    expect(r.formatError).toBeNull();
    expect(r.output).toEqual(JSON.parse(json));
    expect(r.fallbackUsed).toBe(true);
  });

  it("candidateTexts: um texto sem fallback, duas leituras depois de um fallback no meio", () => {
    expect(candidateTexts([{ type: "thinking" }, { type: "text", text: "A" }])).toEqual(["A"]);
    expect(candidateTexts([{ type: "fallback" }, { type: "text", text: "A" }])).toEqual(["A"]);
    expect(candidateTexts([{ type: "text", text: "A" }, { type: "fallback" }, { type: "text", text: "B" }])).toEqual(["B", "AB"]);
    expect(candidateTexts([])).toEqual([""]);
  });
});

describe("falhas da chamada", () => {
  it("erro da API antes de começar a resposta chega como erro do SDK, sem consumo a registrar", async () => {
    api.respond((_req, res) => writeApiError(res, 400, "invalid_request_error", "Schema is too complex for compilation."));
    const e = await generator().generate(request()).catch((x: unknown) => x);
    expect(e).not.toBeInstanceOf(GenerationInterrupted);
    expect((e as { status?: number }).status).toBe(400);
    expect(String((e as Error).message)).toContain("Schema is too complex");
  });

  it("chamada que estoura o prazo no meio do stream lança GenerationInterrupted com a entrada já consumida", async () => {
    const events = messageEvents({ blocks: [{ type: "text", text: sceneJson() }], stopReason: "end_turn", usage: { input: 2222, cacheRead: 111 } });
    api.respond((_req, res) => writeSse(res, events, { stallAfter: 3 }));   // message_start, início do bloco, 1º delta
    const e = await generator().generate(request({ timeoutMs: 400 })).catch((x: unknown) => x);
    expect(e).toBeInstanceOf(GenerationInterrupted);
    const cut = e as GenerationInterrupted;
    expect(cut.partialUsage).toEqual({ input: 2222, output: 1, cacheRead: 111 });
    expect(cut.servedModel).toBe("claude-opus-5-5");
    expect(["APIUserAbortError", "TimeoutError", "AbortError"]).toContain((cut.original as Error).constructor.name === "DOMException" ? (cut.original as Error).name : (cut.original as Error).constructor.name);
  });

  it("prazo estourado antes de a API responder não inventa consumo", async () => {
    api.respond(() => { /* nunca responde */ });
    const e = await generator().generate(request({ timeoutMs: 300 })).catch((x: unknown) => x);
    expect(e).toBeInstanceOf(Error);
    expect(e).not.toBeInstanceOf(GenerationInterrupted);
  });
});
