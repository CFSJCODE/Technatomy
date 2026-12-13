/**
 * PATCH /api/admin/settings de ponta a ponta, contra Postgres real: quem pode chamar, o que o corpo pode trazer
 * e o que chega ao banco e à auditoria. As sessões são de verdade (login com senha, linha na tabela de sessões,
 * papel lido do banco); só o leitor de cookies do Next é trocado, porque ele não existe fora de uma requisição
 * servida pelo Next. As regras de gravação em si estão em settings.test.ts.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const jar = vi.hoisted(() => new Map<string, string>());
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (name: string) => (jar.has(name) ? { name, value: jar.get(name)! } : undefined) }),
}));

import { PATCH } from "@/app/api/admin/settings/route";
import { SESSION_COOKIE } from "@/server/auth/cookies";
import { login } from "@/server/auth/session";
import { asSystem, type Role } from "@/server/db";
import { seedReferenceData } from "@/server/seed";
import { closeDb, createUser, resetDb } from "./helpers";

const ORIGIN = "http://localhost:3000";
const PASSWORD = "senha-de-teste-123";
const users = {} as Record<Role, { id: string; token: string }>;

/**
 * Nove valores, todos diferentes do padrão do código: se uma gravação devolver ao padrão o que o pedido não
 * mandou, a diferença aparece em qualquer um dos nove.
 */
const CUSTOM = {
  defaultProfile: "engineering", timeoutMs: 300_000, maxRetries: 1, maxConcurrentJobs: 4, monthlyBudgetUsd: 75.5,
  alertAtPercent: 60, perUserDailyJobs: 7, repairAttempts: 2, language: "inglês",
};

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

// Cada teste parte do cadastro-semente, das nove configurações personalizadas e de uma trilha de auditoria vazia.
beforeEach(async () => {
  jar.clear();
  await asSystem(async (tx) => {
    await tx`truncate generation_profiles, ai_models, audit_logs, system_settings`;
    await seedReferenceData(tx, null);
    await tx`update system_settings set value = ${tx.json(CUSTOM)} where key = 'ai'`;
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
  const res = await PATCH(new NextRequest(`${ORIGIN}/api/admin/settings`, { method: "PATCH", headers, body: sent.text ?? JSON.stringify(body) }));
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
}

const stored = async () =>
  (await asSystem((tx) => tx<{ value: Record<string, unknown> }[]>`select value from system_settings where key = 'ai'`))[0]?.value;

const trail = () => asSystem((tx) => tx<{ action: string; actor_id: string | null; target_type: string | null; target_id: string | null; ip: string | null; details: unknown }[]>`
  select action, actor_id, target_type, target_id, host(ip) as ip, details from audit_logs order by id`);

const untouched = async () => {
  expect(await stored()).toEqual(CUSTOM);
  expect(await trail()).toEqual([]);
};

describe("PATCH /api/admin/settings: o que um pedido altera", () => {
  it("um pedido com uma configuração só altera essa e deixa as outras oito como estavam", async () => {
    // o endereço de quem pediu é o primeiro da lista que o proxy monta
    const res = await patch({ monthlyBudgetUsd: 120 }, { as: "admin", headers: { "x-forwarded-for": "203.0.113.7, 10.0.0.1" } });

    expect(res).toEqual({ status: 200, body: { ai: { ...CUSTOM, monthlyBudgetUsd: 120 }, changed: ["monthlyBudgetUsd"] } });
    expect(await stored()).toEqual({ ...CUSTOM, monthlyBudgetUsd: 120 });
    expect(await trail()).toEqual([{
      action: "settings.updated", actor_id: users.admin.id, target_type: "system_setting", target_id: "ai", ip: "203.0.113.7",
      details: { changes: { monthlyBudgetUsd: { from: 75.5, to: 120 } } },
    }]);
  });

  it("um pedido que repete os valores guardados responde sem alterar nem registrar nada", async () => {
    expect(await patch({ maxRetries: 1, language: "inglês" }, { as: "admin" })).toEqual({ status: 200, body: { ai: CUSTOM, changed: [] } });
    await untouched();
  });

  it("a recusa da regra chega com o código e a mensagem que a tela mostra", async () => {
    const res = await patch({ defaultProfile: "perfil-que-nao-existe" }, { as: "admin" });

    expect(res).toEqual({ status: 400, body: { error: "bad_default_profile", message: "Perfil não cadastrado ou desabilitado." } });
    await untouched();
  });
});

describe("PATCH /api/admin/settings: quem pode chamar", () => {
  it("sem sessão responde 401 e não altera nada", async () => {
    expect(await patch({ monthlyBudgetUsd: 120 })).toEqual({ status: 401, body: { error: "unauthenticated", message: "Faça login para continuar." } });
    await untouched();
  });

  it("com um cookie que não corresponde a nenhuma sessão responde 401", async () => {
    expect((await patch({ monthlyBudgetUsd: 120 }, { cookie: "cookie-que-nao-e-de-ninguem" })).status).toBe(401);
    await untouched();
  });

  it("o superadministrador também altera", async () => {
    expect((await patch({ monthlyBudgetUsd: 120 }, { as: "super_admin" })).body.changed).toEqual(["monthlyBudgetUsd"]);
    expect((await trail()).map((t) => t.actor_id)).toEqual([users.super_admin.id]);
  });

  it.each(["editor", "viewer"] as const)("o papel %s recebe 403, e nada é alterado nem registrado", async (role) => {
    expect(await patch({ monthlyBudgetUsd: 120 }, { as: role })).toEqual({ status: 403, body: { error: "forbidden", message: "Você não tem permissão para isso." } });
    await untouched();
  });

  it("recusa um pedido de outra origem, mesmo com sessão de administrador", async () => {
    const res = await patch({ monthlyBudgetUsd: 120 }, { as: "admin", headers: { origin: "https://outro-site.example" } });

    expect(res).toEqual({ status: 403, body: { error: "bad_origin", message: "Origem da requisição não permitida." } });
    await untouched();
  });
});

describe("PATCH /api/admin/settings: o que o corpo pode trazer", () => {
  const refusedField = async (body: Record<string, unknown>, field: string) => {
    const res = await patch(body, { as: "admin" });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe("validation");
    expect((res.body.issues as { path: string }[]).map((i) => i.path)).toEqual([field]);
    await untouched();
  };

  it.each([
    ["timeoutMs", 9_999], ["timeoutMs", 1_800_001], ["timeoutMs", 60_000.5], ["timeoutMs", "60000"],
    ["maxRetries", -1], ["maxRetries", 6], ["maxRetries", "2"], ["maxRetries", null],
    ["maxConcurrentJobs", 0], ["maxConcurrentJobs", 33], ["maxConcurrentJobs", "4"],
    ["monthlyBudgetUsd", -0.01], ["monthlyBudgetUsd", 100_000.01], ["monthlyBudgetUsd", "120"],
    ["alertAtPercent", 0], ["alertAtPercent", 101], ["alertAtPercent", 50.5], ["alertAtPercent", "50"],
    ["perUserDailyJobs", 0], ["perUserDailyJobs", 10_001], ["perUserDailyJobs", "10"],
    ["repairAttempts", -1], ["repairAttempts", 3], ["repairAttempts", "1"],
    ["defaultProfile", 5], ["language", 7],
  ])("recusa %s = %j e diz qual campo está errado", async (field, value) => {
    await refusedField({ [field]: value }, field);
  });

  it.each([
    ["timeoutMs", 10_000], ["timeoutMs", 1_800_000], ["maxRetries", 0], ["maxRetries", 5], ["maxConcurrentJobs", 1], ["maxConcurrentJobs", 32],
    ["monthlyBudgetUsd", 0], ["monthlyBudgetUsd", 100_000], ["alertAtPercent", 1], ["alertAtPercent", 100],
    ["perUserDailyJobs", 1], ["perUserDailyJobs", 10_000], ["repairAttempts", 0],
  ])("aceita a ponta da faixa %s = %j", async (field, value) => {
    expect((await patch({ [field]: value }, { as: "admin" })).body.changed).toEqual([field]);
    expect((await stored())![field]).toBe(value);
  });

  it.each([[""], [" "], ["a"], ["x".repeat(61)]])("recusa o idioma %j: ele entra no texto enviado ao modelo em toda geração", async (language) => {
    await refusedField({ language }, "language");
  });

  // O idioma ocupa uma linha do texto enviado ao modelo: uma quebra de linha no meio dele abriria outra linha ali.
  // O caractere nulo, além disso, o banco não guarda.
  it.each([["portu\nguês"], ["português\tdo Brasil"], ["inglês\u0000"]])("recusa o idioma %j, que tem caractere de controle", async (language) => {
    const res = await patch({ language }, { as: "admin" });

    expect(res).toEqual({ status: 400, body: { error: "validation", issues: [{ path: "language", message: "Use um texto de uma linha só, sem caracteres de controle." }] } });
    await untouched();
  });

  it("guarda o idioma sem os espaços das pontas", async () => {
    expect((await patch({ language: "  espanhol  " }, { as: "admin" })).body.changed).toEqual(["language"]);
    expect((await stored())!.language).toBe("espanhol");
  });

  it.each([[{}], [{ banana: 1 }]])("recusa o corpo %j, que não traz nenhuma configuração", async (body) => {
    expect(await patch(body, { as: "admin" })).toEqual({ status: 400, body: { error: "empty_patch", message: "Nada para alterar." } });
    await untouched();
  });

  it("ignora um campo que não é configuração e não o guarda", async () => {
    expect((await patch({ maxRetries: 3, banana: 1 }, { as: "admin" })).body.changed).toEqual(["maxRetries"]);
    expect(await stored()).toEqual({ ...CUSTOM, maxRetries: 3 });
    expect((await trail()).map((t) => t.details)).toEqual([{ changes: { maxRetries: { from: 1, to: 3 } } }]);
  });

  it("recusa um corpo que não foi declarado como JSON", async () => {
    // um formulário de outro site só consegue mandar tipos "simples" como este sem passar pela checagem de CORS
    const res = await patch({ monthlyBudgetUsd: 120 }, { as: "admin", headers: { "content-type": "text/plain" } });

    expect(res).toEqual({ status: 415, body: { error: "bad_content_type", message: "Envie JSON." } });
    await untouched();
  });
});
