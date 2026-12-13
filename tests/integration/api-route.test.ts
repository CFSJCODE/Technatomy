/**
 * O envoltório apiRoute, por onde toda rota de API passa, de ponta a ponta e contra Postgres real: o que ele lê do
 * pedido (o endereço de quem pediu, o tipo do corpo, a origem), o que recusa antes de a rota rodar (o caractere
 * nulo) e o cabeçalho que põe em toda resposta. Onde importa o que chega ao banco, o teste usa uma rota de verdade
 * (configurações, perfis e auditoria); onde importa só a resposta, uma rota mínima montada aqui mesmo.
 * As sessões são de verdade; só o leitor de cookies do Next é trocado, como em settings-route.test.ts.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";

const jar = vi.hoisted(() => new Map<string, string>());
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (name: string) => (jar.has(name) ? { name, value: jar.get(name)! } : undefined) }),
}));

import { GET as getAudit } from "@/app/api/admin/audit/route";
import { PATCH as patchProfile } from "@/app/api/admin/profiles/route";
import { PATCH as patchSettings } from "@/app/api/admin/settings/route";
import { SESSION_COOKIE } from "@/server/auth/cookies";
import { login } from "@/server/auth/session";
import { asSystem } from "@/server/db";
import { serverEnv } from "@/server/env";
import { apiRoute } from "@/server/http";
import { seedReferenceData } from "@/server/seed";
import { closeDb, createUser, resetDb } from "./helpers";

/** A origem configurada para a aplicação neste ambiente. */
const APP = serverEnv.appOrigin;
const PASSWORD = "senha-de-teste-123";
type Who = "admin" | "viewer";
const users = {} as Record<Who, { id: string; token: string }>;
let seededAi: Record<string, unknown>;

beforeAll(async () => {
  await resetDb();
  for (const role of ["admin", "viewer"] as const) {
    const email = `${role}@test.local`;
    const id = await createUser(email, role, PASSWORD);
    const session = await login(email, PASSWORD, {});
    if (!session.ok) throw new Error(`o login de teste falhou para o papel ${role}`);
    users[role] = { id, token: session.token };
  }
});

// Cada teste parte do cadastro-semente e de uma trilha de auditoria vazia (os logins acima também registram).
beforeEach(async () => {
  jar.clear();
  await asSystem(async (tx) => {
    await tx`truncate generation_profiles, ai_models, audit_logs, system_settings`;
    await seedReferenceData(tx, null);
  });
  seededAi = await storedAi();
});
afterAll(closeDb);

type Route = (req: NextRequest, segment?: { params?: Promise<Record<string, string>> }) => Promise<Response>;
interface Sent { as?: Who; method?: "GET" | "PATCH"; url?: string; headers?: Record<string, string | null>; body?: unknown; params?: Record<string, string> }

/** O pedido como a tela manda (mesma origem e, quando há corpo, JSON); cada teste troca só o que quer examinar. */
async function send(route: Route, sent: Sent = {}) {
  jar.clear();
  if (sent.as) jar.set(SESSION_COOKIE, users[sent.as].token);
  const method = sent.method ?? "PATCH";
  const headers = new Headers(method === "GET" ? undefined : { origin: APP, "content-type": "application/json" });
  for (const [name, value] of Object.entries(sent.headers ?? {})) {
    if (value === null) headers.delete(name); else headers.set(name, value);
  }
  const req = new NextRequest(sent.url ?? `${APP}/api/exemplo`, { method, headers, body: method === "GET" ? undefined : JSON.stringify(sent.body ?? {}) });
  const res = await route(req, { params: Promise.resolve(sent.params ?? {}) });
  const text = await res.text();
  let body: unknown = text;
  try { body = JSON.parse(text); } catch { /* a resposta não é JSON: fica o texto */ }
  return { status: res.status, body: body as Record<string, unknown>, cache: res.headers.get("cache-control"), headers: res.headers };
}

const storedAi = async () =>
  (await asSystem((tx) => tx<{ value: Record<string, unknown> }[]>`select value from system_settings where key = 'ai'`))[0]!.value;

const trail = () => asSystem((tx) => tx<{ action: string; ip: string | null }[]>`select action, host(ip) as ip from audit_logs order by id`);

const quickModel = async () =>
  (await asSystem((tx) => tx<{ model: string }[]>`select model from generation_profiles where id = 'quick'`))[0]!.model;

const untouched = async () => {
  expect(await storedAi()).toEqual(seededAi);
  expect(await quickModel()).toBe("claude-sonnet-5-5");
  expect(await trail()).toEqual([]);
};

/** A alteração que os testes usam quando o que interessa é o pedido, não a configuração: o padrão é 20. */
const BUDGET = { monthlyBudgetUsd: 120 };

describe("apiRoute: o endereço de quem pediu (X-Forwarded-For)", () => {
  const change = (forwardedFor: string) => send(patchSettings, { as: "admin", body: BUDGET, headers: { "x-forwarded-for": forwardedFor } });

  it.each([
    ["2001:DB8::1", "2001:db8::1"],
    ["::ffff:192.0.2.1", "::ffff:192.0.2.1"],
    ["198.51.100.9 , 10.0.0.1", "198.51.100.9"],
  ])("guarda na auditoria o endereço de %j como %j", async (forwardedFor, ip) => {
    expect((await change(forwardedFor)).status).toBe(200);
    expect(await trail()).toEqual([{ action: "settings.updated", ip }]);
  });

  // O valor vai para uma coluna inet. Lido como texto qualquer, um valor que não é endereço fazia essa gravação
  // falhar, e a alteração inteira respondia 500. As entradas seguintes da lista são dos proxies, não de quem pediu.
  it.each([
    ["unknown"], ["exemplo.com"], ["'; drop table users; --"], ["203.0.113.7:51234"], ["[2001:db8::1]:443"],
    ["203.0.113.7/24"], ["fe80::1%eth0"], ["unknown, 203.0.113.7"],
  ])("com %j a alteração é gravada do mesmo jeito, sem endereço na auditoria", async (forwardedFor) => {
    expect((await change(forwardedFor)).status).toBe(200);
    expect((await storedAi()).monthlyBudgetUsd).toBe(120);
    expect(await trail()).toEqual([{ action: "settings.updated", ip: null }]);
  });
});

describe("apiRoute: o tipo declarado do corpo (Content-Type)", () => {
  const change = (contentType: string | null) => send(patchSettings, { as: "admin", body: BUDGET, headers: { "content-type": contentType } });

  // "application/json" escrito em outro ponto do cabeçalho não faz o corpo ser JSON: estes são tipos que um
  // formulário de outro site consegue mandar sem passar pela checagem de CORS.
  it.each([
    ["text/plain; a=application/json"], ["text/plain;application/json"], ["multipart/form-data; boundary=application/json"],
    ["application/x-www-form-urlencoded"], ["application/jsonp"], [null],
  ])("recusa %j com 415, mesmo com JSON válido no corpo, e nada é alterado", async (contentType) => {
    const res = await change(contentType);

    expect({ status: res.status, body: res.body }).toEqual({ status: 415, body: { error: "bad_content_type", message: "Envie JSON." } });
    await untouched();
  });

  it.each([["application/json; charset=utf-8"], ["Application/JSON"]])("aceita %j", async (contentType) => {
    expect((await change(contentType)).status).toBe(200);
    expect((await storedAi()).monthlyBudgetUsd).toBe(120);
  });
});

describe("apiRoute: o caractere nulo (U+0000), que o banco não guarda", () => {
  const refusedField = (path: string) => ({
    status: 400, body: { error: "validation", issues: [{ path, message: "O texto contém o caractere nulo (U+0000), que não pode ser guardado." }] },
  });
  const refusedAddress = { status: 400, body: { error: "bad_request", message: "O endereço do pedido contém o caractere nulo (U+0000)." } };

  it("no perfil padrão das configurações: recusa com 400 e diz o campo, em vez de falhar na consulta ao banco", async () => {
    const res = await send(patchSettings, { as: "admin", body: { defaultProfile: "balanced\u0000" } });

    expect({ status: res.status, body: res.body }).toEqual(refusedField("defaultProfile"));
    await untouched();
  });

  it("no modelo de um perfil: recusa com 400 e diz o campo", async () => {
    const res = await send(patchProfile, { as: "admin", body: { id: "quick", model: "claude-opus-5-5\u0000" } });

    expect({ status: res.status, body: res.body }).toEqual(refusedField("model"));
    await untouched();
  });

  it("num campo que a rota não conhece: o campo é descartado como qualquer outro, e o pedido vale", async () => {
    const res = await send(patchSettings, { as: "admin", body: { ...BUDGET, "banana\u0000": "x\u0000" } });

    expect(res.status).toBe(200);
    expect(await storedAi()).toEqual({ ...seededAi, ...BUDGET });
  });

  it("as seis letras de \\u0000, escritas por extenso, são texto comum: o pedido vale e o texto é guardado", async () => {
    const language = "barra \\u0000 por extenso";

    expect((await send(patchSettings, { as: "admin", body: { language } })).status).toBe(200);
    expect((await storedAi()).language).toBe(language);
  });

  it.each([
    ["no valor de um parâmetro da consulta", "?action=user%00"],
    ["no nome de um parâmetro da consulta", "?a%00=1"],
  ])("%s: recusa com 400, em vez de falhar na consulta ao banco", async (_where, query) => {
    const res = await send(getAudit, { as: "admin", method: "GET", url: `${APP}/api/admin/audit${query}` });

    expect({ status: res.status, body: res.body }).toEqual(refusedAddress);
  });

  it("num parâmetro do caminho: recusa com 400, e a rota não chega a rodar", async () => {
    let ran = 0;
    const route = apiRoute({ permission: "admin.access" }, async ({ params }) => { ran++; return { params }; });

    const res = await send(route, { as: "admin", method: "GET", params: { id: "abc\u0000" } });

    expect({ status: res.status, body: res.body }).toEqual(refusedAddress);
    expect(ran).toBe(0);
  });

  it("sem sessão a resposta continua sendo 401: quem não entrou não fica sabendo de mais nada", async () => {
    expect((await send(getAudit, { method: "GET", url: `${APP}/api/admin/audit?action=user%00` })).status).toBe(401);
    expect((await send(patchSettings, { body: { defaultProfile: "balanced\u0000" } })).status).toBe(401);
  });
});

describe("apiRoute: nenhuma resposta da API pode ficar guardada em cache", () => {
  it.each([
    ["uma alteração aceita", 200, () => send(patchSettings, { as: "admin", body: BUDGET })],
    ["uma leitura", 200, () => send(getAudit, { as: "admin", method: "GET", url: `${APP}/api/admin/audit` })],
    ["um corpo recusado pela validação", 400, () => send(patchSettings, { as: "admin", body: { maxRetries: 99 } })],
    ["uma recusa da regra da rota", 400, () => send(patchSettings, { as: "admin", body: { defaultProfile: "perfil-que-nao-existe" } })],
    ["um pedido sem sessão", 401, () => send(patchSettings, { body: BUDGET })],
    ["um papel sem permissão", 403, () => send(patchSettings, { as: "viewer", body: BUDGET })],
    ["um pedido de outra origem", 403, () => send(patchSettings, { as: "admin", body: BUDGET, headers: { origin: "https://outro-site.example" } })],
    ["um corpo que não é JSON", 415, () => send(patchSettings, { as: "admin", body: BUDGET, headers: { "content-type": "text/plain" } })],
  ])("%s (%i) responde com Cache-Control: no-store", async (_case, status, request) => {
    const res = await request();

    expect(res.status).toBe(status);
    expect(res.cache).toBe("no-store");
  });

  it("um erro interno também, e o incidente fica registrado", async () => {
    const route = apiRoute({ permission: "admin.access" }, async () => { throw new Error("falha de propósito"); });
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const res = await send(route, { as: "admin", method: "GET" });

      expect({ status: res.status, body: res.body }).toEqual({ status: 500, body: { error: "internal", message: "Erro interno. O incidente foi registrado." } });
      expect(res.cache).toBe("no-store");
      expect(logged).toHaveBeenCalledTimes(1);
    } finally {
      logged.mockRestore();
    }
  });

  it("a rota que monta a própria resposta ganha o cabeçalho e mantém o cookie que ela pôs", async () => {
    const route = apiRoute({ permission: "admin.access" }, async () => {
      const res = NextResponse.json({ ok: true });
      res.cookies.set("marca", "1", { httpOnly: true });
      return res;
    });

    const res = await send(route, { as: "admin", method: "GET" });

    expect({ status: res.status, body: res.body, cache: res.cache }).toEqual({ status: 200, body: { ok: true }, cache: "no-store" });
    expect(res.headers.getSetCookie()).toEqual([expect.stringMatching(/^marca=1;.*HttpOnly/)]);
  });

  it("a rota que define o próprio Cache-Control fica com o dela", async () => {
    const route = apiRoute({ permission: "admin.access" }, async () => new Response("ok", { headers: { "cache-control": "private, max-age=60" } }));

    const res = await send(route, { as: "admin", method: "GET" });

    expect({ status: res.status, body: res.body, cache: res.cache }).toEqual({ status: 200, body: "ok", cache: "private, max-age=60" });
  });

  it("uma resposta cujos cabeçalhos não podem ser alterados é refeita com o cabeçalho, sem perder o resto", async () => {
    // Response.redirect devolve cabeçalhos imutáveis: escrever neles lança TypeError
    const route = apiRoute({ permission: "admin.access" }, async () => Response.redirect(`${APP}/login`, 303));

    const res = await send(route, { as: "admin", method: "GET" });

    expect({ status: res.status, location: res.headers.get("location"), cache: res.cache }).toEqual({ status: 303, location: `${APP}/login`, cache: "no-store" });
  });
});

describe("apiRoute: as duas origens aceitas num pedido que altera", () => {
  // Nos outros testes o pedido chega pelo próprio endereço configurado, e as duas origens aceitas são uma só.
  // Aqui ele chega por outro endereço (como o de uma prévia), e cada uma é testada sozinha.
  const ELSEWHERE = "https://previa-abc.example";
  const change = (origin: string) => send(patchSettings, { as: "admin", url: `${ELSEWHERE}/api/admin/settings`, body: BUDGET, headers: { origin } });

  it("aceita a origem configurada para a aplicação, mesmo com o pedido chegando por outro endereço", async () => {
    expect((await change(APP)).status).toBe(200);
    expect((await storedAi()).monthlyBudgetUsd).toBe(120);
  });

  it("aceita a origem do próprio endereço por onde o pedido chegou", async () => {
    expect((await change(ELSEWHERE)).status).toBe(200);
    expect((await storedAi()).monthlyBudgetUsd).toBe(120);
  });

  // A comparação é da origem inteira: esquema, nome e porta.
  it.each([
    ["https://outro-site.example"], ["http://previa-abc.example"], ["https://previa-abc.example:8443"],
    ["https://previa-abc.example.outro-site.example"], ["null"],
  ])("recusa a origem %j", async (origin) => {
    const res = await change(origin);

    expect({ status: res.status, body: res.body }).toEqual({ status: 403, body: { error: "bad_origin", message: "Origem da requisição não permitida." } });
    await untouched();
  });
});
