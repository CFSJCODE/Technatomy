/**
 * As regras de alteração de contas, chamadas direto e contra Postgres real: o que uma rota não consegue provocar.
 * O papel de quem pede muda entre a leitura da sessão e a alteração, o registro de auditoria falha no meio, dois
 * pedidos chegam ao mesmo tempo. O caminho completo de um pedido está em users-route.test.ts.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { hashPassword } from "@/server/auth/password";
import { createUser, setUserPassword, updateUser } from "@/server/auth/users";
import { asSystem, type Role } from "@/server/db";
import { HttpError } from "@/server/http-error";
import { closeDb, resetDb } from "./helpers";

const PASSWORD = "senha-de-teste-123";
let HASH = "";
let seq = 0;

beforeAll(async () => { HASH = await hashPassword(PASSWORD); });
beforeEach(resetDb);
afterAll(closeDb);

/** Uma conta criada direto no banco, com `live` sessões ativas. */
async function account(role: Role, o: { status?: "active" | "blocked"; live?: number } = {}) {
  const n = ++seq;
  return asSystem(async (tx) => {
    const [u] = await tx<{ id: string }[]>`
      insert into users (email, password_hash, display_name, role, status)
      values (${`conta-${n}@test.local`}, ${HASH}, ${`Conta ${n}`}, ${role}, ${o.status ?? "active"}) returning id`;
    for (let i = 0; i < (o.live ?? 0); i++) {
      await tx`insert into sessions (id, user_id, expires_at) values (${`conta-${n}-viva-${i}`}, ${u!.id}, now() + interval '1 day')`;
    }
    return { id: u!.id, role };
  });
}

const row = async (id: string) =>
  (await asSystem((tx) => tx<{ role: Role; status: string }[]>`select role, status from users where id = ${id}`))[0];

const liveSessions = async (userId: string) =>
  (await asSystem((tx) => tx<{ n: number }[]>`
    select count(*)::int as n from sessions where user_id = ${userId} and revoked_at is null and expires_at > now()`))[0]!.n;

const trail = () => asSystem((tx) => tx<{ action: string; actor_id: string | null; target_id: string | null; details: unknown }[]>`
  select action, actor_id, target_id, details from audit_logs order by id`);

/** O que a regra recusou, na forma que a rota devolve. Qualquer outro erro passa adiante e derruba o teste. */
async function refusal(work: Promise<unknown>) {
  try { await work; } catch (e) {
    if (e instanceof HttpError) return { status: e.status, code: e.code, message: e.message };
    throw e;
  }
  return "aceito";
}

describe("updateUser: o papel de quem pede vale como está no banco na hora da alteração", () => {
  it("quem deixou de ser administrador depois de a sessão ser lida não altera mais ninguém", async () => {
    const actor = await account("admin");
    const alvo = await account("viewer", { live: 1 });
    await asSystem((tx) => tx`update users set role = 'editor' where id = ${actor.id}`);

    // o papel passado é o da sessão, lido antes do rebaixamento
    expect(await refusal(updateUser({ id: actor.id, role: "admin" }, alvo.id, { status: "blocked" })))
      .toEqual({ status: 403, code: "forbidden", message: "Você não tem permissão para isso." });
    expect(await row(alvo.id)).toEqual({ role: "viewer", status: "active" });
    expect(await liveSessions(alvo.id)).toBe(1);
    expect(await trail()).toEqual([]);
  });

  it("quem era super admin e virou admin passa a ter os limites de um admin", async () => {
    const actor = await account("super_admin");
    const alvo = await account("admin");
    await asSystem((tx) => tx`update users set role = 'admin' where id = ${actor.id}`);

    expect(await refusal(updateUser({ id: actor.id, role: "super_admin" }, alvo.id, { role: "viewer" })))
      .toEqual({ status: 403, code: "forbidden", message: "Seu papel não permite esta alteração." });
    expect(await row(alvo.id)).toEqual({ role: "admin", status: "active" });
  });

  it("quem foi promovido depois de a sessão ser lida já vale pelo papel novo", async () => {
    const actor = await account("admin");
    const alvo = await account("admin");
    await asSystem((tx) => tx`update users set role = 'super_admin' where id = ${actor.id}`);

    expect(await refusal(updateUser({ id: actor.id, role: "admin" }, alvo.id, { role: "viewer" }))).toBe("aceito");
    expect(await row(alvo.id)).toEqual({ role: "viewer", status: "active" });
  });

  it("quem foi bloqueado depois de a sessão ser lida não altera mais ninguém", async () => {
    const actor = await account("super_admin");
    const alvo = await account("editor");
    await asSystem((tx) => tx`update users set status = 'blocked' where id = ${actor.id}`);

    expect(await refusal(updateUser({ id: actor.id, role: "super_admin" }, alvo.id, { role: "admin" })))
      .toEqual({ status: 401, code: "unauthenticated", message: "Faça login para continuar." });
    expect(await row(alvo.id)).toEqual({ role: "editor", status: "active" });
  });

  it("uma conta que não existe mais não altera ninguém", async () => {
    const alvo = await account("editor");

    expect(await refusal(updateUser({ id: "00000000-0000-4000-8000-000000000000", role: "super_admin" }, alvo.id, { role: "admin" })))
      .toEqual({ status: 401, code: "unauthenticated", message: "Faça login para continuar." });
    expect(await row(alvo.id)).toEqual({ role: "editor", status: "active" });
  });
});

describe("updateUser: a alteração, as sessões e a auditoria valem juntas", () => {
  it("se o registro de auditoria falha, nem a alteração nem o encerramento das sessões ficam gravados", async () => {
    const actor = await account("admin");
    const alvo = await account("editor", { live: 2 });

    // um endereço que o banco não aceita na coluna da trilha: o registro falha depois de a conta já ter sido alterada
    await expect(updateUser(actor, alvo.id, { status: "blocked" }, "isto não é um endereço")).rejects.toThrow();

    expect(await row(alvo.id)).toEqual({ role: "editor", status: "active" });
    expect(await liveSessions(alvo.id)).toBe(2);
    expect(await trail()).toEqual([]);
  });
});

describe("updateUser: dois pedidos ao mesmo tempo", () => {
  it("dois super admins se rebaixando um ao outro: um consegue, o outro é recusado, e sobra um super admin", async () => {
    for (let round = 0; round < 5; round++) {
      const a = await account("super_admin");
      const b = await account("super_admin");

      const answers = await Promise.all([
        refusal(updateUser(a, b.id, { role: "admin" })),
        refusal(updateUser(b, a.id, { role: "admin" })),
      ]);

      // quem chega depois já é admin quando a vez dele começa: é recusado pela regra, não por um erro do banco
      expect(answers.slice().sort((x, y) => (x === "aceito" ? -1 : 0) - (y === "aceito" ? -1 : 0)))
        .toEqual(["aceito", { status: 403, code: "forbidden", message: "Seu papel não permite esta alteração." }]);
      const roles = [(await row(a.id))!.role, (await row(b.id))!.role].sort();
      expect(roles).toEqual(["admin", "super_admin"]);
    }
  });

  it("duas alterações diferentes na mesma conta valem as duas, e cada registro mostra o que aquele pedido mudou", async () => {
    for (let round = 0; round < 5; round++) {
      await asSystem((tx) => tx`truncate audit_logs`);
      const x = await account("admin");
      const y = await account("admin");
      const alvo = await account("editor");

      await Promise.all([updateUser(x, alvo.id, { role: "viewer" }), updateUser(y, alvo.id, { status: "blocked" })]);

      expect(await row(alvo.id)).toEqual({ role: "viewer", status: "blocked" });
      const changes = (await trail()).filter((e) => e.action === "user.updated").map((e) => ({ by: e.actor_id, details: e.details }));
      expect(changes).toHaveLength(2);
      expect(changes).toContainEqual({ by: x.id, details: { changes: { role: { from: "editor", to: "viewer" } } } });
      expect(changes).toContainEqual({ by: y.id, details: { changes: { status: { from: "active", to: "blocked" } } } });
    }
  });
});

const NEW = { email: "nova@test.local", displayName: "Nova Pessoa", role: "editor", password: "uma-senha-inicial-1" } as const;
const emails = async () => (await asSystem((tx) => tx<{ email: string }[]>`select email from users order by email`)).map((u) => u.email);

describe("createUser", () => {
  it("quem deixou de ser administrador depois de a sessão ser lida não cria contas", async () => {
    const actor = await account("admin");
    await asSystem((tx) => tx`update users set role = 'viewer' where id = ${actor.id}`);
    const before = await emails();

    expect(await refusal(createUser({ id: actor.id, role: "admin" }, NEW)))
      .toEqual({ status: 403, code: "forbidden", message: "Você não tem permissão para isso." });
    expect(await emails()).toEqual(before);
  });

  it("quem era super admin e virou admin não cria mais um admin", async () => {
    const actor = await account("super_admin");
    await asSystem((tx) => tx`update users set role = 'admin' where id = ${actor.id}`);

    expect(await refusal(createUser({ id: actor.id, role: "super_admin" }, { ...NEW, role: "admin" })))
      .toEqual({ status: 403, code: "forbidden", message: "Seu papel não permite criar uma conta com este papel." });
  });

  it("se o registro de auditoria falha, a conta não fica criada", async () => {
    const actor = await account("admin");
    const before = await emails();

    await expect(createUser(actor, NEW, "isto não é um endereço")).rejects.toThrow();
    expect(await emails()).toEqual(before);
  });

  it("dois pedidos ao mesmo tempo com o mesmo e-mail: um cria, o outro responde que o e-mail já tem conta", async () => {
    const a = await account("admin");
    const b = await account("admin");

    const answers = await Promise.all([refusal(createUser(a, NEW)), refusal(createUser(b, { ...NEW, displayName: "Outra Pessoa" }))]);

    expect(answers.filter((x) => x === "aceito")).toHaveLength(1);
    expect(answers.filter((x) => x !== "aceito")).toEqual([{ status: 409, code: "email_taken", message: "Já existe um usuário com este e-mail." }]);
    expect((await emails()).filter((e) => e === NEW.email)).toHaveLength(1);
  });
});

describe("setUserPassword", () => {
  const NEXT = "uma-senha-nova-de-teste-9";
  const hashOf = async (id: string) => (await asSystem((tx) => tx<{ password_hash: string }[]>`select password_hash from users where id = ${id}`))[0]!.password_hash;

  it("quem deixou de ser administrador depois de a sessão ser lida não redefine senhas", async () => {
    const actor = await account("admin");
    const alvo = await account("viewer", { live: 1 });
    const before = await hashOf(alvo.id);
    await asSystem((tx) => tx`update users set role = 'editor' where id = ${actor.id}`);

    expect(await refusal(setUserPassword({ id: actor.id, role: "admin" }, alvo.id, NEXT)))
      .toEqual({ status: 403, code: "forbidden", message: "Você não tem permissão para isso." });
    expect(await hashOf(alvo.id)).toBe(before);
    expect(await liveSessions(alvo.id)).toBe(1);
    expect(await trail()).toEqual([]);
  });

  it("quem era super admin e virou admin não redefine mais a senha de um admin", async () => {
    const actor = await account("super_admin");
    const alvo = await account("admin");
    const before = await hashOf(alvo.id);
    await asSystem((tx) => tx`update users set role = 'admin' where id = ${actor.id}`);

    expect(await refusal(setUserPassword({ id: actor.id, role: "super_admin" }, alvo.id, NEXT)))
      .toEqual({ status: 403, code: "forbidden", message: "Seu papel não permite esta alteração." });
    expect(await hashOf(alvo.id)).toBe(before);
  });

  it("se o registro de auditoria falha, a senha continua a antiga e as sessões continuam abertas", async () => {
    const actor = await account("admin");
    const alvo = await account("editor", { live: 2 });
    const before = await hashOf(alvo.id);

    await expect(setUserPassword(actor, alvo.id, NEXT, "isto não é um endereço")).rejects.toThrow();
    expect(await hashOf(alvo.id)).toBe(before);
    expect(await liveSessions(alvo.id)).toBe(2);
  });

  it("o alvo que muda de papel enquanto o pedido espera na fila vale como está na hora: um admin não redefine a senha de quem virou admin", async () => {
    const actor = await account("admin");
    const boss = await account("super_admin");
    const alvo = await account("editor");
    const before = await hashOf(alvo.id);

    // a promoção entra na fila antes do pedido de senha e, com o mesmo cadeado, termina antes dele
    const [promo, pw] = await Promise.all([
      refusal(updateUser(boss, alvo.id, { role: "admin" })),
      (async () => { await new Promise((r) => setTimeout(r, 30)); return refusal(setUserPassword(actor, alvo.id, NEXT)); })(),
    ]);

    expect(promo).toBe("aceito");
    expect(pw).toEqual({ status: 403, code: "forbidden", message: "Seu papel não permite esta alteração." });
    expect(await hashOf(alvo.id)).toBe(before);
  });
});
