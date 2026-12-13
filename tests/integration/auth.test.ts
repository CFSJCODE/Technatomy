import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { asSystem } from "@/server/db";
import { login, resolveSession, revokeAllSessions, hasRecentReauth, reauthenticate } from "@/server/auth/session";
import { rateLimit } from "@/server/rate-limit";
import { closeDb, createUser, resetDb } from "./helpers";

let userId: string;
beforeAll(async () => {
  await resetDb();
  userId = await createUser("carla@test.local", "editor", "uma-senha-bem-longa");
});
afterAll(closeDb);

describe("sessões", () => {
  it("login válido cria sessão; o banco guarda só o hash do token", async () => {
    const r = await login("Carla@Test.local ", "uma-senha-bem-longa", { ip: "127.0.0.1" });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const rows = await asSystem((tx) => tx<{ id: string }[]>`select id from sessions where user_id = ${userId}`);
    expect(rows.some((s) => s.id === r.token)).toBe(false);
    const u = await resolveSession(r.token);
    expect(u?.email).toBe("carla@test.local");
    expect(u && hasRecentReauth(u)).toBe(true);
    expect(u && hasRecentReauth(u, Date.now() + 11 * 60_000)).toBe(false);
  });

  it("e-mail inexistente e senha errada têm a mesma resposta", async () => {
    const a = await login("ninguem@test.local", "qualquer-coisa-123", {});
    const b = await login("carla@test.local", "senha-errada-123", {});
    expect(a).toEqual({ ok: false, reason: "invalid" });
    expect(b).toEqual({ ok: false, reason: "invalid" });
  });

  it("bloqueia a conta após 5 falhas seguidas, mesmo com a senha certa depois", async () => {
    for (let i = 0; i < 5; i++) await login("carla@test.local", `errada-${i}-xxxxxx`, {});
    const r = await login("carla@test.local", "uma-senha-bem-longa", {});
    expect(r).toEqual({ ok: false, reason: "locked" });
    await asSystem((tx) => tx`update users set locked_until = null, failed_logins = 0 where id = ${userId}`);
  });

  it("revogação e bloqueio invalidam sessões existentes na hora", async () => {
    const r = await login("carla@test.local", "uma-senha-bem-longa", {});
    if (!r.ok) throw new Error("login falhou");
    await revokeAllSessions(userId, userId);
    expect(await resolveSession(r.token)).toBeNull();

    const r2 = await login("carla@test.local", "uma-senha-bem-longa", {});
    if (!r2.ok) throw new Error("login falhou");
    await asSystem((tx) => tx`update users set status = 'blocked' where id = ${userId}`);
    expect(await resolveSession(r2.token)).toBeNull();
    await asSystem((tx) => tx`update users set status = 'active' where id = ${userId}`);
  });

  it("reautenticação exige a senha correta", async () => {
    const r = await login("carla@test.local", "uma-senha-bem-longa", {});
    if (!r.ok) throw new Error("login falhou");
    expect(await reauthenticate(r.user, "errada-xxxxxxxx")).toBe(false);
    expect(await reauthenticate(r.user, "uma-senha-bem-longa")).toBe(true);
  });

  it("tokens malformados não chegam a consultar sessão válida", async () => {
    expect(await resolveSession("")).toBeNull();
    expect(await resolveSession("x".repeat(500))).toBeNull();
    expect(await resolveSession("token-inexistente")).toBeNull();
  });
});

describe("rate limit", () => {
  it("permite até o limite na janela e bloqueia depois", async () => {
    const results = [];
    for (let i = 0; i < 4; i++) results.push((await rateLimit("test:ip:1", 3, 60)).allowed);
    expect(results).toEqual([true, true, true, false]);
  });
});
