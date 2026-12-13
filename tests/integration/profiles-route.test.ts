/**
 * PATCH /api/admin/profiles de ponta a ponta, contra Postgres real: de onde o pedido pode vir, quem pode chamar,
 * o que o corpo pode trazer e o que chega à regra e à auditoria. As sessões são de verdade (login com senha,
 * linha na tabela de sessões, papel lido do banco); só o leitor de cookies do Next é trocado, porque ele não
 * existe fora de uma requisição servida pelo Next. As regras de edição em si estão em profiles.test.ts.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const jar = vi.hoisted(() => new Map<string, string>());
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (name: string) => (jar.has(name) ? { name, value: jar.get(name)! } : undefined) }),
}));

import { PATCH } from "@/app/api/admin/profiles/route";
import { SESSION_COOKIE } from "@/server/auth/cookies";
import { login } from "@/server/auth/session";
import { asSystem, type Role } from "@/server/db";
import { seedReferenceData } from "@/server/seed";
import { closeDb, createUser, resetDb } from "./helpers";

const ORIGIN = "http://localhost:3000";
const PASSWORD = "senha-de-teste-123";
const users = {} as Record<Role, { id: string; token: string }>;

beforeAll(async () => {
  await resetDb();
  for (const role of ["super_admin", "admin", "editor", "viewer"] as const) {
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
    await tx`truncate generation_profiles, ai_models, audit_logs`;
    await seedReferenceData(tx, null);
  });
});
afterAll(closeDb);

interface Sent { as?: Role; cookie?: string; headers?: Record<string, string | null>; text?: string }

/** O pedido como a tela manda (mesma origem, JSON); cada teste troca só o que quer examinar. */
async function patch(body: unknown, sent: Sent = {}) {
  jar.clear();
  const token = sent.cookie ?? (sent.as ? users[sent.as].token : undefined);
  if (token !== undefined) jar.set(SESSION_COOKIE, token);
  const headers = new Headers({ origin: ORIGIN, "content-type": "application/json" });
  for (const [name, value] of Object.entries(sent.headers ?? {})) {
    if (value === null) headers.delete(name); else headers.set(name, value);
  }
  const res = await PATCH(new NextRequest(`${ORIGIN}/api/admin/profiles`, { method: "PATCH", headers, body: sent.text ?? JSON.stringify(body) }));
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
}

const stored = async (id: string) =>
  (await asSystem((tx) => tx<{ model: string; effort: string; max_tokens: number; enabled: boolean }[]>`
    select model, effort, max_tokens, enabled from generation_profiles where id = ${id}`))[0];

const trail = () => asSystem((tx) => tx<{ action: string; actor_id: string | null; target_id: string | null; ip: string | null; details: unknown }[]>`
  select action, actor_id, target_id, host(ip) as ip, details from audit_logs order by id`);

const QUICK = { model: "claude-sonnet-5-5", effort: "low", max_tokens: 16000, enabled: true };
const untouched = async () => {
  expect(await stored("quick")).toEqual(QUICK);
  expect(await trail()).toEqual([]);
};

describe("PATCH /api/admin/profiles: quem pode chamar", () => {
  it("sem sessão responde 401 e não altera nada", async () => {
    expect(await patch({ id: "quick", enabled: false })).toEqual({ status: 401, body: { error: "unauthenticated", message: "Faça login para continuar." } });
    await untouched();
  });

  it("com um cookie que não corresponde a nenhuma sessão responde 401", async () => {
    expect((await patch({ id: "quick", enabled: false }, { cookie: "cookie-que-nao-e-de-ninguem" })).status).toBe(401);
    await untouched();
  });

  it("o administrador altera o perfil, e a auditoria guarda quem alterou, o quê e de qual endereço", async () => {
    // o endereço de quem pediu é o primeiro da lista que o proxy monta
    const res = await patch({ id: "quick", effort: "medium" }, { as: "admin", headers: { "x-forwarded-for": "203.0.113.7, 10.0.0.1" } });

    expect(res).toEqual({ status: 200, body: { changed: ["effort"] } });
    expect(await stored("quick")).toEqual({ ...QUICK, effort: "medium" });
    expect(await trail()).toEqual([{
      action: "profile.updated", actor_id: users.admin.id, target_id: "quick", ip: "203.0.113.7",
      details: { changes: { effort: { from: "low", to: "medium" } } },
    }]);
  });

  it("o superadministrador também altera", async () => {
    expect(await patch({ id: "quick", enabled: false }, { as: "super_admin" })).toEqual({ status: 200, body: { changed: ["enabled"] } });
    expect((await trail()).map((t) => t.actor_id)).toEqual([users.super_admin.id]);
  });

  it.each(["editor", "viewer"] as const)("o papel %s recebe 403, e nada é alterado nem registrado", async (role) => {
    expect(await patch({ id: "quick", enabled: false }, { as: role })).toEqual({ status: 403, body: { error: "forbidden", message: "Você não tem permissão para isso." } });
    await untouched();
  });
});

describe("PATCH /api/admin/profiles: de onde o pedido pode vir", () => {
  it("recusa um pedido de outra origem, mesmo com sessão de administrador", async () => {
    const res = await patch({ id: "quick", enabled: false }, { as: "admin", headers: { origin: "https://outro-site.example" } });

    expect(res).toEqual({ status: 403, body: { error: "bad_origin", message: "Origem da requisição não permitida." } });
    await untouched();
  });

  it.each([
    ["sem nenhuma marca do navegador", {}],
    ["marcado como vindo de outro site", { "sec-fetch-site": "cross-site" }],
  ])("recusa um pedido sem Origin %s", async (_case, marks) => {
    const res = await patch({ id: "quick", enabled: false }, { as: "admin", headers: { origin: null, ...marks } });

    expect(res.status).toBe(403);
    expect(res.body.error).toBe("bad_origin");
    await untouched();
  });

  it("aceita um pedido sem Origin que o navegador marcou como da mesma origem", async () => {
    const res = await patch({ id: "quick", enabled: false }, { as: "admin", headers: { origin: null, "sec-fetch-site": "same-origin" } });

    expect(res).toEqual({ status: 200, body: { changed: ["enabled"] } });
  });
});

describe("PATCH /api/admin/profiles: o que o corpo pode trazer", () => {
  const refusedField = async (body: Record<string, unknown>, field: string) => {
    const res = await patch(body, { as: "admin" });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe("validation");
    expect((res.body.issues as { path: string }[]).map((i) => i.path)).toEqual([field]);
    await untouched();
  };

  it.each([[1023], [128001], [2000.5], ["20000"]])("recusa o limite %j e diz qual campo está errado", async (maxTokens) => {
    await refusedField({ id: "quick", maxTokens }, "maxTokens");
  });

  it.each([[1024], [128000]])("aceita a ponta %i da faixa do limite", async (maxTokens) => {
    expect(await patch({ id: "quick", maxTokens }, { as: "admin" })).toEqual({ status: 200, body: { changed: ["maxTokens"] } });
    expect((await stored("quick"))!.max_tokens).toBe(maxTokens);
  });

  it("recusa um esforço fora da lista", async () => {
    await refusedField({ id: "quick", effort: "ultra" }, "effort");
  });

  it("recusa um estado que não é verdadeiro ou falso: um texto nunca vira estado", async () => {
    await refusedField({ id: "quick", enabled: "false" }, "enabled");
  });

  it.each([["Quick"], ["quick perfil"], ["../quick"], [""], [undefined]])("recusa o identificador %j", async (id) => {
    await refusedField({ id, enabled: false }, "id");
  });

  it("recusa um corpo que não foi declarado como JSON", async () => {
    // um formulário de outro site só consegue mandar tipos "simples" como este sem passar pela checagem de CORS
    const res = await patch({ id: "quick", enabled: false }, { as: "admin", headers: { "content-type": "text/plain" } });

    expect(res).toEqual({ status: 415, body: { error: "bad_content_type", message: "Envie JSON." } });
    await untouched();
  });

  it("recusa um corpo declarado como JSON que não é JSON", async () => {
    const res = await patch(null, { as: "admin", text: "{ id: quick" });

    expect(res).toEqual({ status: 400, body: { error: "bad_json", message: "JSON inválido." } });
    await untouched();
  });

  it("a recusa da regra chega com o código e a mensagem que a tela mostra", async () => {
    const res = await patch({ id: "quick", model: "modelo-que-nao-existe" }, { as: "admin" });

    expect(res).toEqual({ status: 400, body: { error: "bad_model", message: "Modelo não cadastrado ou desabilitado." } });
    await untouched();
  });
});
