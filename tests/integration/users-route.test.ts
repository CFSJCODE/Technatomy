/**
 * As rotas de usuários do Control Center de ponta a ponta, contra Postgres real: quem pode chamar, o que o pedido
 * pode trazer e o que chega ao banco e à auditoria. As sessões de quem pede são de verdade (login com senha, linha
 * na tabela de sessões, papel lido do banco); só o leitor de cookies do Next é trocado, porque ele não existe fora
 * de uma requisição servida pelo Next. O que uma rota não consegue provocar (papel que muda no meio do pedido,
 * auditoria que falha, dois pedidos ao mesmo tempo) está em users.test.ts.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const jar = vi.hoisted(() => new Map<string, string>());
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (name: string) => (jar.has(name) ? { name, value: jar.get(name)! } : undefined) }),
}));

import { POST } from "@/app/api/admin/users/route";
import { PATCH } from "@/app/api/admin/users/[id]/route";
import { POST as RESET } from "@/app/api/admin/users/[id]/password/route";
import { SESSION_COOKIE } from "@/server/auth/cookies";
import { hashPassword } from "@/server/auth/password";
import { login, resolveSession } from "@/server/auth/session";
import { asSystem, type Role } from "@/server/db";
import { closeDb, createUser, resetDb } from "./helpers";

const ORIGIN = "http://localhost:3000";
const PASSWORD = "senha-de-teste-123";
const ROLES = ["super_admin", "admin", "editor", "viewer"] as const;
const UNKNOWN_ID = "00000000-0000-4000-8000-000000000000";
/** Quem pede: uma conta por papel, com sessão aberta por login de verdade. */
const users = {} as Record<Role, { id: string; token: string }>;
/** O hash da senha de teste, calculado uma vez: cada alvo é criado direto no banco com ele. */
let HASH = "";

beforeAll(async () => {
  await resetDb();
  HASH = await hashPassword(PASSWORD);
  for (const role of ROLES) {
    const email = `${role}@test.local`;
    const id = await createUser(email, role, PASSWORD);
    const session = await login(email, PASSWORD, {});
    if (!session.ok) throw new Error(`o login de teste falhou para o papel ${role}`);
    users[role] = { id, token: session.token };
  }
});

// Cada teste parte de quem pede no estado inicial, sem alvos e com a trilha de auditoria vazia: assim nenhum
// depende do que o anterior fez, nem quando o anterior falha no meio.
beforeEach(async () => {
  jar.clear();
  await asSystem(async (tx) => {
    await tx`delete from users where email like 'alvo-%'`;
    for (const role of ROLES) await tx`update users set role = ${role}, status = 'active' where id = ${users[role].id}`;
    await tx`update sessions set revoked_at = null, reauth_at = now()`;
    await tx`truncate audit_logs`;
  });
});
afterAll(closeDb);

type Route = (req: NextRequest, segment?: { params?: Promise<Record<string, string>> }) => Promise<Response>;
interface Sent { as?: Role; headers?: Record<string, string | null> }

/** O pedido como a tela manda (mesma origem, JSON); cada teste troca só o que quer examinar. */
async function send(route: Route, method: "PATCH" | "POST", path: string, params: Record<string, string>, body: unknown, sent: Sent) {
  jar.clear();
  if (sent.as) jar.set(SESSION_COOKIE, users[sent.as].token);
  const headers = new Headers({ origin: ORIGIN, "content-type": "application/json" });
  for (const [name, value] of Object.entries(sent.headers ?? {})) {
    if (value === null) headers.delete(name); else headers.set(name, value);
  }
  const res = await route(new NextRequest(`${ORIGIN}${path}`, { method, headers, body: JSON.stringify(body) }), { params: Promise.resolve(params) });
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
}

const patch = (id: string, body: unknown, sent: Sent = {}) =>
  send(PATCH, "PATCH", `/api/admin/users/${encodeURIComponent(id)}`, { id }, body, sent);

const create = (body: unknown, sent: Sent = {}) => send(POST, "POST", "/api/admin/users", {}, body, sent);

const reset = (id: string, body: unknown, sent: Sent = {}) =>
  send(RESET, "POST", `/api/admin/users/${encodeURIComponent(id)}/password`, { id }, body, sent);

/**
 * A rota antiga ficava esperando por si mesma quando um Super Admin pedia para encerrar as próprias sessões:
 * o pedido tem de responder, e sem demora. Se não responder, as conexões presas são soltas antes de o teste
 * falhar, senão todos os testes seguintes esperariam pelas travas delas.
 */
async function answered<T>(work: Promise<T>): Promise<T> {
  const late = Symbol("sem resposta");
  let timer: NodeJS.Timeout | undefined;
  const first = await Promise.race([work, new Promise<typeof late>((resolve) => { timer = setTimeout(() => resolve(late), 3000); })]);
  clearTimeout(timer);
  if (first !== late) return first as T;
  await asSystem((tx) => tx`select pg_terminate_backend(pid) from pg_stat_activity
    where datname = current_database() and pid <> pg_backend_pid() and (state = 'idle in transaction' or wait_event_type = 'Lock')`);
  throw new Error("o pedido não respondeu em 3 segundos");
}

let seq = 0;
interface TargetOptions { status?: "active" | "blocked"; live?: number; failedLogins?: number; locked?: boolean }

/** Uma conta para ser alterada, com `live` sessões ativas. O endereço começa com "alvo-" para a limpeza achar. */
async function target(role: Role, o: TargetOptions = {}) {
  const n = ++seq;
  const made = { id: "", email: `alvo-${n}@test.local`, displayName: `Alvo ${n}` };
  await asSystem(async (tx) => {
    const [u] = await tx<{ id: string }[]>`
      insert into users (email, password_hash, display_name, role, status, failed_logins, locked_until)
      values (${made.email}, ${HASH}, ${made.displayName}, ${role}, ${o.status ?? "active"}, ${o.failedLogins ?? 0},
        ${o.locked ? tx`now() + interval '10 minutes'` : null})
      returning id`;
    made.id = u!.id;
    for (let i = 0; i < (o.live ?? 0); i++) {
      await tx`insert into sessions (id, user_id, expires_at) values (${`alvo-${n}-viva-${i}`}, ${made.id}, now() + interval '1 day')`;
    }
  });
  return made;
}

const row = async (id: string) =>
  (await asSystem((tx) => tx<{ role: Role; status: string; failed_logins: number; locked: boolean }[]>`
    select role, status, failed_logins, coalesce(locked_until > now(), false) as locked from users where id = ${id}`))[0];

const liveSessions = async (userId: string) =>
  (await asSystem((tx) => tx<{ n: number }[]>`
    select count(*)::int as n from sessions where user_id = ${userId} and revoked_at is null and expires_at > now()`))[0]!.n;

const trail = () => asSystem((tx) => tx<{ action: string; actor_id: string | null; target_type: string | null; target_id: string | null; ip: string | null; details: unknown }[]>`
  select action, actor_id, target_type, target_id, host(ip) as ip, details from audit_logs order by id`);

/** A conta ficou como estava: mesmo papel e situação, as mesmas sessões ativas, nada na trilha. */
async function untouched(id: string, was: { role: Role; status?: "active" | "blocked"; live?: number }) {
  expect(await row(id)).toMatchObject({ role: was.role, status: was.status ?? "active" });
  expect(await liveSessions(id)).toBe(was.live ?? 0);
  expect(await trail()).toEqual([]);
}

const FORBIDDEN_ROLE = { status: 403, body: { error: "forbidden", message: "Seu papel não permite esta alteração." } };

/** As contas cujo endereço começa com "alvo-": as que os testes criam, pela rota ou direto no banco. */
const accounts = () => asSystem((tx) => tx<{ email: string; display_name: string; role: Role; status: string }[]>`
  select email, display_name, role, status from users where email like 'alvo-%' order by email`);

/** Um pedido de criação completo e válido; cada teste troca só o que quer examinar. */
const NEW = { email: "alvo-novo@test.local", displayName: "Nova Pessoa", role: "editor", password: "uma-senha-inicial-1" };

describe("PATCH /api/admin/users/[id]: o que um pedido altera", () => {
  it("trocar o papel grava o papel novo, encerra as sessões da pessoa e registra o antes e o depois", async () => {
    const alvo = await target("editor", { live: 2 });
    // o endereço de quem pediu é o primeiro da lista que o proxy monta
    const res = await patch(alvo.id, { role: "admin" }, { as: "super_admin", headers: { "x-forwarded-for": "203.0.113.7, 10.0.0.1" } });

    expect(res).toEqual({ status: 200, body: { user: { ...alvo, role: "admin", status: "active" }, changed: ["role"], sessionsRevoked: 2 } });
    expect(await row(alvo.id)).toMatchObject({ role: "admin", status: "active" });
    expect(await liveSessions(alvo.id)).toBe(0);
    const entry = { actor_id: users.super_admin.id, target_type: "user", target_id: alvo.id, ip: "203.0.113.7" };
    expect(await trail()).toEqual([
      { ...entry, action: "user.updated", details: { changes: { role: { from: "editor", to: "admin" } } } },
      { ...entry, action: "auth.sessions_revoked", details: { count: 2 } },
    ]);
  });

  it("bloquear muda a situação e encerra as sessões da pessoa", async () => {
    const alvo = await target("viewer", { live: 1 });
    const res = await patch(alvo.id, { status: "blocked" }, { as: "admin" });

    expect(res).toEqual({ status: 200, body: { user: { ...alvo, role: "viewer", status: "blocked" }, changed: ["status"], sessionsRevoked: 1 } });
    expect(await row(alvo.id)).toMatchObject({ role: "viewer", status: "blocked" });
    expect(await liveSessions(alvo.id)).toBe(0);
    const entry = { actor_id: users.admin.id, target_type: "user", target_id: alvo.id, ip: null };
    expect(await trail()).toEqual([
      { ...entry, action: "user.updated", details: { changes: { status: { from: "active", to: "blocked" } } } },
      { ...entry, action: "auth.sessions_revoked", details: { count: 1 } },
    ]);
  });

  it("o token de quem foi bloqueado deixa de valer na hora, e a senha deixa de abrir sessão", async () => {
    const alvo = await target("editor");
    const open = await login(alvo.email, PASSWORD, {});
    if (!open.ok) throw new Error("o login do alvo falhou");
    expect(await resolveSession(open.token)).not.toBeNull();

    await patch(alvo.id, { status: "blocked" }, { as: "admin" });

    expect(await resolveSession(open.token)).toBeNull();
    expect(await login(alvo.email, PASSWORD, {})).toEqual({ ok: false, reason: "blocked" });
  });

  it("reativar devolve o acesso pela senha, mas não ressuscita a sessão encerrada no bloqueio", async () => {
    const alvo = await target("editor");
    const open = await login(alvo.email, PASSWORD, {});
    if (!open.ok) throw new Error("o login do alvo falhou");
    await patch(alvo.id, { status: "blocked" }, { as: "admin" });

    const res = await patch(alvo.id, { status: "active" }, { as: "admin" });

    expect(res).toEqual({ status: 200, body: { user: { ...alvo, role: "editor", status: "active" }, changed: ["status"], sessionsRevoked: 0 } });
    expect(await resolveSession(open.token)).toBeNull();
    expect((await login(alvo.email, PASSWORD, {})).ok).toBe(true);
  });

  it("reativar limpa as tentativas erradas e o bloqueio temporário, para a pessoa conseguir entrar", async () => {
    const alvo = await target("editor", { status: "blocked", failedLogins: 5, locked: true });
    const res = await patch(alvo.id, { status: "active" }, { as: "admin" });

    expect(res.status).toBe(200);
    expect(await row(alvo.id)).toEqual({ role: "editor", status: "active", failed_logins: 0, locked: false });
    expect(await trail()).toEqual([{
      action: "user.updated", actor_id: users.admin.id, target_type: "user", target_id: alvo.id, ip: null,
      details: { changes: { status: { from: "blocked", to: "active" } } },
    }]);
  });

  it("encerrar as sessões sem mudar papel nem situação conta só as que estavam ativas", async () => {
    const alvo = await target("editor", { live: 2 });
    await asSystem((tx) => tx`insert into sessions (id, user_id, expires_at, revoked_at) values
      ('alvo-vencida', ${alvo.id}, now() - interval '1 hour', null),
      ('alvo-ja-encerrada', ${alvo.id}, now() + interval '1 day', '2026-01-01T00:00:00Z')`);

    const res = await patch(alvo.id, { revokeSessions: true }, { as: "admin" });

    expect(res).toEqual({ status: 200, body: { user: { ...alvo, role: "editor", status: "active" }, changed: [], sessionsRevoked: 2 } });
    expect(await liveSessions(alvo.id)).toBe(0);
    // a vencida e a que já estava encerrada ficam como estavam: não entram na conta nem ganham data nova
    const others = await asSystem((tx) => tx<{ id: string; revoked_at: Date | null }[]>`
      select id, revoked_at from sessions where id in ('alvo-vencida', 'alvo-ja-encerrada') order by id`);
    expect(others).toEqual([{ id: "alvo-ja-encerrada", revoked_at: new Date("2026-01-01T00:00:00Z") }, { id: "alvo-vencida", revoked_at: null }]);
    expect(await trail()).toEqual([{
      action: "auth.sessions_revoked", actor_id: users.admin.id, target_type: "user", target_id: alvo.id, ip: null, details: { count: 2 },
    }]);
  });

  it("papel e situação no mesmo pedido saem num registro só", async () => {
    const alvo = await target("editor", { live: 1 });
    const res = await patch(alvo.id, { role: "viewer", status: "blocked" }, { as: "admin" });

    expect(res).toEqual({ status: 200, body: { user: { ...alvo, role: "viewer", status: "blocked" }, changed: ["role", "status"], sessionsRevoked: 1 } });
    const entry = { actor_id: users.admin.id, target_type: "user", target_id: alvo.id, ip: null };
    expect(await trail()).toEqual([
      { ...entry, action: "user.updated", details: { changes: { role: { from: "editor", to: "viewer" }, status: { from: "active", to: "blocked" } } } },
      { ...entry, action: "auth.sessions_revoked", details: { count: 1 } },
    ]);
  });

  it("repetir o papel e a situação que a pessoa já tem não altera, não encerra sessões e não registra nada", async () => {
    const alvo = await target("editor", { live: 2 });
    const res = await patch(alvo.id, { role: "editor", status: "active" }, { as: "admin" });

    expect(res).toEqual({ status: 200, body: { user: { ...alvo, role: "editor", status: "active" }, changed: [], sessionsRevoked: 0 } });
    await untouched(alvo.id, { role: "editor", live: 2 });
  });

  it("pedir para encerrar as sessões de quem não tem nenhuma responde zero e não registra nada", async () => {
    const alvo = await target("viewer");
    const res = await patch(alvo.id, { revokeSessions: true }, { as: "admin" });

    expect(res).toEqual({ status: 200, body: { user: { ...alvo, role: "viewer", status: "active" }, changed: [], sessionsRevoked: 0 } });
    await untouched(alvo.id, { role: "viewer" });
  });
});

describe("PATCH /api/admin/users/[id]: o que cada papel pode alterar", () => {
  it.each([
    ["admin", { status: "blocked" }], ["admin", { role: "viewer" }], ["admin", { revokeSessions: true }],
    ["super_admin", { status: "blocked" }], ["super_admin", { role: "viewer" }], ["super_admin", { revokeSessions: true }],
  ] as const)("um admin não mexe na conta de um %s (pedido %j)", async (role, body) => {
    const alvo = await target(role, { live: 1 });

    expect(await patch(alvo.id, body, { as: "admin" })).toEqual(FORBIDDEN_ROLE);
    await untouched(alvo.id, { role, live: 1 });
  });

  it.each(["admin", "super_admin"] as const)("um admin não promove ninguém a %s", async (role) => {
    const alvo = await target("editor", { live: 1 });

    expect(await patch(alvo.id, { role }, { as: "admin" })).toEqual(FORBIDDEN_ROLE);
    await untouched(alvo.id, { role: "editor", live: 1 });
  });

  it.each([["editor", "viewer"], ["viewer", "editor"]] as const)("um admin troca o papel de %s para %s", async (from, to) => {
    const alvo = await target(from);
    const res = await patch(alvo.id, { role: to }, { as: "admin" });

    expect(res.status).toBe(200);
    expect(await row(alvo.id)).toMatchObject({ role: to });
  });

  it("um super admin rebaixa outro super admin", async () => {
    const alvo = await target("super_admin");
    const res = await patch(alvo.id, { role: "admin" }, { as: "super_admin" });

    expect(res.status).toBe(200);
    expect(await row(alvo.id)).toMatchObject({ role: "admin" });
  });

  it.each([
    ["super_admin", { revokeSessions: true }], ["super_admin", { role: "admin" }], ["super_admin", { status: "blocked" }],
    ["super_admin", { status: "active" }], ["admin", { revokeSessions: true }], ["admin", { role: "viewer" }],
  ] as const)("ninguém altera a própria conta por esta rota: %s com %j", async (role, body) => {
    const res = await answered(patch(users[role].id, body, { as: role }));

    expect(res).toEqual({ status: 400, body: { error: "self", message: "Você não pode alterar a própria conta por aqui." } });
    expect(await row(users[role].id)).toMatchObject({ role, status: "active" });
    expect(await resolveSession(users[role].token)).not.toBeNull();
    expect(await trail()).toEqual([]);
  });

  it("o próprio id escrito em maiúsculas continua sendo a própria conta", async () => {
    const res = await answered(patch(users.super_admin.id.toUpperCase(), { role: "admin" }, { as: "super_admin" }));

    expect(res).toEqual({ status: 400, body: { error: "self", message: "Você não pode alterar a própria conta por aqui." } });
    expect(await row(users.super_admin.id)).toMatchObject({ role: "super_admin", status: "active" });
  });

  it("o id de outra pessoa escrito em maiúsculas é o mesmo id", async () => {
    const alvo = await target("editor");
    const res = await patch(alvo.id.toUpperCase(), { role: "viewer" }, { as: "admin" });

    expect(res.status).toBe(200);
    expect(await row(alvo.id)).toMatchObject({ role: "viewer" });
  });
});

describe("PATCH /api/admin/users/[id]: o que o pedido pode trazer", () => {
  it("um id que não é de ninguém responde 404", async () => {
    expect(await patch(UNKNOWN_ID, { status: "blocked" }, { as: "admin" }))
      .toEqual({ status: 404, body: { error: "not_found", message: "Usuário não encontrado." } });
    expect(await trail()).toEqual([]);
  });

  it.each(["nao-e-uuid", "123", "00000000-0000-4000-8000-00000000000", "'; drop table users; --"])(
    "um id que não tem a forma de um id (%j) responde 404, não um erro interno", async (id) => {
      expect(await patch(id, { status: "blocked" }, { as: "admin" }))
        .toEqual({ status: 404, body: { error: "not_found", message: "Usuário não encontrado." } });
    });

  it.each([{}, { revokeSessions: false }])("um pedido que não pede nada (%j) é recusado e não entra na auditoria", async (body) => {
    const alvo = await target("editor", { live: 1 });

    expect(await patch(alvo.id, body, { as: "admin" })).toEqual({ status: 400, body: { error: "empty_patch", message: "Nada para alterar." } });
    await untouched(alvo.id, { role: "editor", live: 1 });
  });

  it.each([
    [{ role: "dono" }, "role"], [{ status: "suspenso" }, "status"], [{ revokeSessions: "sim" }, "revokeSessions"],
  ])("um valor fora do que a rota aceita (%j) é recusado com o nome do campo", async (body, path) => {
    const alvo = await target("editor", { live: 1 });
    const res = await patch(alvo.id, body, { as: "admin" });

    expect(res.status).toBe(400);
    expect(res.body.error).toBe("validation");
    expect((res.body.issues as { path: string }[]).map((i) => i.path)).toEqual([path]);
    await untouched(alvo.id, { role: "editor", live: 1 });
  });
});

describe("PATCH /api/admin/users/[id]: quem pode chamar", () => {
  it("sem sessão responde 401 e não altera nada", async () => {
    const alvo = await target("editor", { live: 1 });

    expect(await patch(alvo.id, { status: "blocked" })).toEqual({ status: 401, body: { error: "unauthenticated", message: "Faça login para continuar." } });
    await untouched(alvo.id, { role: "editor", live: 1 });
  });

  it.each(["editor", "viewer"] as const)("o papel %s responde 403 e não altera nada", async (role) => {
    const alvo = await target("viewer", { live: 1 });

    expect(await patch(alvo.id, { status: "blocked" }, { as: role })).toEqual({ status: 403, body: { error: "forbidden", message: "Você não tem permissão para isso." } });
    await untouched(alvo.id, { role: "viewer", live: 1 });
  });

  it("sem a senha confirmada nos últimos 10 minutos responde 401 e pede a confirmação", async () => {
    const alvo = await target("editor", { live: 1 });
    await asSystem((tx) => tx`update sessions set reauth_at = now() - interval '11 minutes' where user_id = ${users.admin.id}`);

    expect(await patch(alvo.id, { status: "blocked" }, { as: "admin" }))
      .toEqual({ status: 401, body: { error: "reauth_required", message: "Confirme sua senha para esta operação." } });
    await untouched(alvo.id, { role: "editor", live: 1 });
  });

  it("um pedido vindo de outra origem responde 403 e não altera nada", async () => {
    const alvo = await target("editor", { live: 1 });

    expect(await patch(alvo.id, { status: "blocked" }, { as: "admin", headers: { origin: "https://outro-site.example" } }))
      .toEqual({ status: 403, body: { error: "bad_origin", message: "Origem da requisição não permitida." } });
    await untouched(alvo.id, { role: "editor", live: 1 });
  });
});

describe("POST /api/admin/users: o que um pedido cria", () => {
  it("um admin cria um editor, e a criação entra na auditoria com o papel dado", async () => {
    const res = await create(NEW, { as: "admin", headers: { "x-forwarded-for": "203.0.113.7" } });

    expect(res.status).toBe(200);
    const made = res.body.user as { id: string };
    expect(res.body).toEqual({ user: { id: expect.stringMatching(/^[0-9a-f-]{36}$/), email: NEW.email, displayName: NEW.displayName, role: "editor", status: "active" } });
    expect(await accounts()).toEqual([{ email: NEW.email, display_name: NEW.displayName, role: "editor", status: "active" }]);
    expect(await trail()).toEqual([{
      action: "user.created", actor_id: users.admin.id, target_type: "user", target_id: made.id, ip: "203.0.113.7", details: { role: "editor" },
    }]);
  });

  it("a pessoa criada entra com a senha inicial combinada", async () => {
    await create(NEW, { as: "admin" });

    expect((await login(NEW.email, NEW.password, {})).ok).toBe(true);
    expect(await login(NEW.email, "outra-senha-qualquer-1", {})).toEqual({ ok: false, reason: "invalid" });
  });

  it("a senha não volta na resposta, não vai para a auditoria e é guardada só como hash", async () => {
    const res = await create(NEW, { as: "admin" });

    expect(JSON.stringify([res, await trail()])).not.toContain(NEW.password);
    const [stored] = await asSystem((tx) => tx<{ password_hash: string }[]>`select password_hash from users where email = ${NEW.email}`);
    expect(stored!.password_hash).toMatch(/^\$argon2id\$/);
  });

  it("o e-mail é guardado em minúsculas e sem os espaços das pontas; o nome, sem os espaços das pontas", async () => {
    const res = await create({ ...NEW, email: "  Alvo-Novo@Test.Local ", displayName: "  Nova Pessoa  " }, { as: "admin" });

    expect(res.status).toBe(200);
    expect(await accounts()).toEqual([{ email: "alvo-novo@test.local", display_name: "Nova Pessoa", role: "editor", status: "active" }]);
  });

  it("um e-mail que já tem conta, mesmo escrito com outras maiúsculas, responde 409 e não cria outra", async () => {
    const alvo = await target("viewer");
    const res = await create({ ...NEW, email: alvo.email.toUpperCase() }, { as: "admin" });

    expect(res).toEqual({ status: 409, body: { error: "email_taken", message: "Já existe um usuário com este e-mail." } });
    expect(await accounts()).toEqual([{ email: alvo.email, display_name: alvo.displayName, role: "viewer", status: "active" }]);
    expect(await trail()).toEqual([]);
  });
});

describe("POST /api/admin/users: o papel que cada um pode dar", () => {
  it.each(["admin", "super_admin"] as const)("um admin não cria um %s", async (role) => {
    expect(await create({ ...NEW, role }, { as: "admin" }))
      .toEqual({ status: 403, body: { error: "forbidden", message: "Seu papel não permite criar uma conta com este papel." } });
    expect(await accounts()).toEqual([]);
    expect(await trail()).toEqual([]);
  });

  it.each(["editor", "viewer"] as const)("um admin cria um %s", async (role) => {
    expect((await create({ ...NEW, role }, { as: "admin" })).status).toBe(200);
    expect(await accounts()).toMatchObject([{ role }]);
  });

  it.each(["admin", "super_admin"] as const)("um super admin cria um %s", async (role) => {
    expect((await create({ ...NEW, role }, { as: "super_admin" })).status).toBe(200);
    expect(await accounts()).toMatchObject([{ role }]);
  });
});

describe("POST /api/admin/users: o que o pedido pode trazer", () => {
  it("uma senha com menos de 12 caracteres é recusada com a mensagem da regra", async () => {
    expect(await create({ ...NEW, password: "onze-letras" }, { as: "admin" }))
      .toEqual({ status: 400, body: { error: "weak_password", message: "A senha precisa de pelo menos 12 caracteres." } });
    expect(await accounts()).toEqual([]);
    expect(await trail()).toEqual([]);
  });

  it.each([
    ["sem e-mail", { email: undefined }, "email"],
    ["e-mail sem arroba", { email: "alvo-sem-arroba" }, "email"],
    ["nome só de espaços", { displayName: "   " }, "displayName"],
    ["nome com 81 caracteres", { displayName: "n".repeat(81) }, "displayName"],
    ["papel que não existe", { role: "dono" }, "role"],
    ["sem papel", { role: undefined }, "role"],
    ["sem senha", { password: undefined }, "password"],
    ["senha com 257 caracteres", { password: "s".repeat(257) }, "password"],
  ])("um pedido com %s é recusado com o nome do campo", async (_label, change, path) => {
    const res = await create({ ...NEW, ...change }, { as: "admin" });

    expect(res.status).toBe(400);
    expect(res.body.error).toBe("validation");
    expect((res.body.issues as { path: string }[]).map((i) => i.path)).toEqual([path]);
    expect(await accounts()).toEqual([]);
  });
});

describe("POST /api/admin/users: quem pode chamar", () => {
  it.each([
    ["sem sessão", {}, { status: 401, body: { error: "unauthenticated", message: "Faça login para continuar." } }],
    ["o papel editor", { as: "editor" }, { status: 403, body: { error: "forbidden", message: "Você não tem permissão para isso." } }],
    ["o papel viewer", { as: "viewer" }, { status: 403, body: { error: "forbidden", message: "Você não tem permissão para isso." } }],
    ["um pedido de outra origem", { as: "admin", headers: { origin: "https://outro-site.example" } }, { status: 403, body: { error: "bad_origin", message: "Origem da requisição não permitida." } }],
  ] as const)("%s não cria conta", async (_label, sent, refused) => {
    expect(await create(NEW, sent as Sent)).toEqual(refused);
    expect(await accounts()).toEqual([]);
  });

  it("sem a senha confirmada nos últimos 10 minutos responde 401 e não cria conta", async () => {
    await asSystem((tx) => tx`update sessions set reauth_at = now() - interval '11 minutes' where user_id = ${users.admin.id}`);

    expect(await create(NEW, { as: "admin" })).toEqual({ status: 401, body: { error: "reauth_required", message: "Confirme sua senha para esta operação." } });
    expect(await accounts()).toEqual([]);
  });
});

const NEW_PASSWORD = "uma-senha-nova-de-teste-9";

describe("POST /api/admin/users/[id]/password: o que o pedido altera", () => {
  it("troca a senha: a antiga deixa de abrir sessão e a nova abre", async () => {
    const alvo = await target("editor");
    const res = await reset(alvo.id, { password: NEW_PASSWORD }, { as: "admin" });

    expect(res).toEqual({ status: 200, body: { sessionsRevoked: 0 } });
    expect(await login(alvo.email, PASSWORD, {})).toEqual({ ok: false, reason: "invalid" });
    expect((await login(alvo.email, NEW_PASSWORD, {})).ok).toBe(true);
  });

  it("encerra as sessões ativas da pessoa e registra a troca e quantas eram, sem a senha", async () => {
    const alvo = await target("editor", { live: 2 });
    const res = await reset(alvo.id, { password: NEW_PASSWORD }, { as: "super_admin", headers: { "x-forwarded-for": "203.0.113.9" } });

    expect(res).toEqual({ status: 200, body: { sessionsRevoked: 2 } });
    expect(await liveSessions(alvo.id)).toBe(0);
    const entry = { actor_id: users.super_admin.id, target_type: "user", target_id: alvo.id, ip: "203.0.113.9" };
    expect(await trail()).toEqual([
      { ...entry, action: "user.password_reset", details: {} },
      { ...entry, action: "auth.sessions_revoked", details: { count: 2 } },
    ]);
  });

  it("a senha não aparece na resposta nem na auditoria e é guardada só como hash", async () => {
    const alvo = await target("viewer", { live: 1 });
    const res = await reset(alvo.id, { password: NEW_PASSWORD }, { as: "admin" });

    expect(JSON.stringify([res, await trail()])).not.toContain(NEW_PASSWORD);
    const [stored] = await asSystem((tx) => tx<{ password_hash: string }[]>`select password_hash from users where id = ${alvo.id}`);
    expect(stored!.password_hash).toMatch(/^\$argon2id\$/);
  });

  it("limpa as tentativas erradas e o bloqueio temporário, mas não reativa uma conta bloqueada", async () => {
    const alvo = await target("editor", { status: "blocked", failedLogins: 5, locked: true });
    await reset(alvo.id, { password: NEW_PASSWORD }, { as: "admin" });

    expect(await row(alvo.id)).toMatchObject({ status: "blocked", failed_logins: 0, locked: false });
    expect(await login(alvo.email, NEW_PASSWORD, {})).toEqual({ ok: false, reason: "blocked" });
  });

  it("o token de uma sessão aberta antes da troca deixa de valer", async () => {
    const alvo = await target("editor");
    const open = await login(alvo.email, PASSWORD, {});
    if (!open.ok) throw new Error("o login do alvo falhou");

    await reset(alvo.id, { password: NEW_PASSWORD }, { as: "admin" });

    expect(await resolveSession(open.token)).toBeNull();
  });
});

describe("POST /api/admin/users/[id]/password: o papel de quem pede", () => {
  it.each(["admin", "super_admin"] as const)("um admin não redefine a senha de um %s", async (role) => {
    const alvo = await target(role, { live: 1 });
    expect(await reset(alvo.id, { password: NEW_PASSWORD }, { as: "admin" })).toEqual(FORBIDDEN_ROLE);
    expect(await trail()).toEqual([]);
    expect((await login(alvo.email, PASSWORD, {})).ok).toBe(true);
  });

  it.each(["editor", "viewer"] as const)("um admin redefine a senha de um %s", async (role) => {
    const alvo = await target(role);
    expect((await reset(alvo.id, { password: NEW_PASSWORD }, { as: "admin" })).status).toBe(200);
  });

  it.each(["admin", "super_admin"] as const)("um super admin redefine a senha de um %s", async (role) => {
    const alvo = await target(role);
    expect((await reset(alvo.id, { password: NEW_PASSWORD }, { as: "super_admin" })).status).toBe(200);
  });

  it("ninguém redefine a própria senha por aqui, nem com o id em maiúsculas", async () => {
    for (const id of [users.super_admin.id, users.super_admin.id.toUpperCase()]) {
      expect(await answered(reset(id, { password: NEW_PASSWORD }, { as: "super_admin" })))
        .toEqual({ status: 400, body: { error: "self", message: "Você não pode alterar a própria conta por aqui." } });
    }
    expect(await trail()).toEqual([]);
    expect((await login("super_admin@test.local", PASSWORD, {})).ok).toBe(true);
  });
});

describe("POST /api/admin/users/[id]/password: o que o pedido pode trazer", () => {
  it("uma senha com menos de 12 caracteres é recusada e a antiga continua valendo", async () => {
    const alvo = await target("editor", { live: 1 });
    expect(await reset(alvo.id, { password: "onze-letras" }, { as: "admin" }))
      .toEqual({ status: 400, body: { error: "weak_password", message: "A senha precisa de pelo menos 12 caracteres." } });
    expect(await trail()).toEqual([]);
    expect((await login(alvo.email, PASSWORD, {})).ok).toBe(true);
  });

  it.each([
    ["corpo sem senha", {}],
    ["senha que não é texto", { password: 123456789012 }],
    ["senha com 257 caracteres", { password: "s".repeat(257) }],
  ])("%s é recusado com o nome do campo", async (_label, body) => {
    const alvo = await target("editor");
    const res = await reset(alvo.id, body, { as: "admin" });

    expect(res.status).toBe(400);
    expect(res.body.error).toBe("validation");
    expect((res.body.issues as { path: string }[]).map((i) => i.path)).toEqual(["password"]);
  });

  it("um id que não é UUID responde 404, e um UUID sem conta também", async () => {
    const notFound = { status: 404, body: { error: "not_found", message: "Usuário não encontrado." } };
    expect(await reset("nao-e-um-uuid", { password: NEW_PASSWORD }, { as: "admin" })).toEqual(notFound);
    expect(await reset(UNKNOWN_ID, { password: NEW_PASSWORD }, { as: "admin" })).toEqual(notFound);
  });
});

describe("POST /api/admin/users/[id]/password: quem pode chamar", () => {
  it.each([
    ["sem sessão", {}, { status: 401, body: { error: "unauthenticated", message: "Faça login para continuar." } }],
    ["o papel editor", { as: "editor" }, { status: 403, body: { error: "forbidden", message: "Você não tem permissão para isso." } }],
    ["o papel viewer", { as: "viewer" }, { status: 403, body: { error: "forbidden", message: "Você não tem permissão para isso." } }],
    ["um pedido de outra origem", { as: "admin", headers: { origin: "https://outro-site.example" } }, { status: 403, body: { error: "bad_origin", message: "Origem da requisição não permitida." } }],
  ] as const)("%s não redefine senha", async (_label, sent, refused) => {
    const alvo = await target("editor");
    expect(await reset(alvo.id, { password: NEW_PASSWORD }, sent as Sent)).toEqual(refused);
    expect((await login(alvo.email, PASSWORD, {})).ok).toBe(true);
  });

  it("sem a senha confirmada nos últimos 10 minutos responde 401 e não troca nada", async () => {
    const alvo = await target("editor");
    await asSystem((tx) => tx`update sessions set reauth_at = now() - interval '11 minutes' where user_id = ${users.admin.id}`);

    expect(await reset(alvo.id, { password: NEW_PASSWORD }, { as: "admin" }))
      .toEqual({ status: 401, body: { error: "reauth_required", message: "Confirme sua senha para esta operação." } });
    expect((await login(alvo.email, PASSWORD, {})).ok).toBe(true);
  });
});
