/**
 * A revogação de uma credencial pelo endereço que a tela monta: um id que não é um UUID ou que não existe responde 404
 * (não 500), e um pedido que não revogou nada não deixa registro de revogação na auditoria. Sessões e leitor de
 * cookies como em users-route.test.ts.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const jar = vi.hoisted(() => new Map<string, string>());
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (name: string) => (jar.has(name) ? { name, value: jar.get(name)! } : undefined) }),
}));

import { DELETE } from "@/app/api/admin/credentials/[id]/route";
import { SESSION_COOKIE } from "@/server/auth/cookies";
import { login } from "@/server/auth/session";
import { asSystem } from "@/server/db";
import { closeDb, createUser, resetDb } from "./helpers";

const ORIGIN = "http://localhost:3000";
const PASSWORD = "senha-de-teste-123";
const UNKNOWN_ID = "00000000-0000-4000-8000-000000000000";
let token = "";

beforeAll(async () => {
  await resetDb();
  await createUser("super@test.local", "super_admin", PASSWORD);
  const session = await login("super@test.local", PASSWORD, {});
  if (!session.ok) throw new Error("o login de teste falhou");
  token = session.token;
});
beforeEach(async () => {
  jar.clear();
  jar.set(SESSION_COOKIE, token);
  await asSystem(async (tx) => {
    await tx`update sessions set reauth_at = now(), revoked_at = null`;
    await tx`truncate audit_logs`;
  });
});
afterAll(closeDb);

async function call(id: string) {
  const res = await DELETE(
    new NextRequest(`${ORIGIN}/api/admin/credentials/${encodeURIComponent(id)}`, {
      method: "DELETE",
      headers: { origin: ORIGIN, "content-type": "application/json" },
    }),
    { params: Promise.resolve({ id }) },
  );
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
}

const audits = () => asSystem((tx) => tx<{ action: string }[]>`select action from audit_logs where action like 'credential.%'`);

describe("DELETE /api/admin/credentials/[id]", () => {
  it("um id que não é UUID responde 404, não 500", async () => {
    expect(await call("nao-e-um-uuid"))
      .toEqual({ status: 404, body: { error: "not_found", message: "Credencial não encontrada ou já revogada." } });
  });

  it("um UUID sem credencial responde 404 e não deixa registro de revogação", async () => {
    expect((await call(UNKNOWN_ID)).status).toBe(404);
    expect(await audits()).toEqual([]);
  });
});
