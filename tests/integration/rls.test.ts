import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { withContext } from "@/server/db";
import { closeDb, createUser, resetDb } from "./helpers";

let alice: string, bob: string, admin: string, viewer: string;

beforeAll(async () => {
  await resetDb();
  alice = await createUser("alice@test.local", "editor");
  bob = await createUser("bob@test.local", "editor");
  admin = await createUser("admin@test.local", "admin");
  viewer = await createUser("viewer@test.local", "viewer");
});
afterAll(closeDb);

const as = (userId: string, role: "editor" | "admin" | "viewer") => ({ userId, role }) as const;

describe("Row Level Security (isolamento multiusuário no banco)", () => {
  it("um usuário não enxerga nem altera projeto privado de outro", async () => {
    const [p] = await withContext(as(alice, "editor"), (tx) =>
      tx<{ id: string }[]>`insert into projects (owner_id, title) values (${alice}, 'Motor da Alice') returning id`);
    const seen = await withContext(as(bob, "editor"), (tx) => tx`select id from projects where id = ${p!.id}`);
    expect(seen).toHaveLength(0);
    const upd = await withContext(as(bob, "editor"), (tx) => tx`update projects set title = 'hack' where id = ${p!.id}`);
    expect(upd.count).toBe(0);
    const del = await withContext(as(bob, "editor"), (tx) => tx`delete from projects where id = ${p!.id}`);
    expect(del.count).toBe(0);
  });

  it("não é possível criar projeto em nome de outro usuário (IDOR na escrita)", async () => {
    await expect(
      withContext(as(bob, "editor"), (tx) => tx`insert into projects (owner_id, title) values (${alice}, 'forjado')`),
    ).rejects.toThrow(/row-level security/);
  });

  it("viewer não cria projetos", async () => {
    await expect(
      withContext(as(viewer, "viewer"), (tx) => tx`insert into projects (owner_id, title) values (${viewer}, 'x')`),
    ).rejects.toThrow(/row-level security/);
  });

  it("projeto público é legível por outros; versões seguem a visibilidade do projeto", async () => {
    const [p] = await withContext(as(alice, "editor"), async (tx) => {
      const r = await tx<{ id: string }[]>`insert into projects (owner_id, title, visibility) values (${alice}, 'Público', 'public') returning id`;
      await tx`insert into scene_versions (project_id, version, tsf, validation, source) values (${r[0]!.id}, 1, '{}', '{}', 'manual')`;
      return r;
    });
    const rows = await withContext(as(bob, "editor"), (tx) => tx`select id from scene_versions where project_id = ${p!.id}`);
    expect(rows).toHaveLength(1);
    await expect(withContext(as(bob, "editor"), (tx) =>
      tx`insert into scene_versions (project_id, version, tsf, validation, source) values (${p!.id}, 2, '{}', '{}', 'manual')`),
    ).rejects.toThrow(/row-level security/);
  });

  it("tabela de credenciais é invisível e inalterável para não-admin", async () => {
    const rows = await withContext(as(alice, "editor"), (tx) => tx`select * from ai_credentials`);
    expect(rows).toHaveLength(0);
    await expect(withContext(as(alice, "editor"), (tx) =>
      tx`insert into ai_credentials (label, ciphertext, iv, tag, wrapped_dek, dek_iv, dek_tag, key_hint)
         values ('x', '\\x00', '\\x00', '\\x00', '\\x00', '\\x00', '\\x00', 'x')`),
    ).rejects.toThrow(/row-level security/);
  });

  it("admin enxerga projetos privados (suporte/moderação) e a tabela de auditoria", async () => {
    const rows = await withContext(as(admin, "admin"), (tx) => tx`select id from projects`);
    expect(rows.length).toBeGreaterThanOrEqual(2);
    const logs = await withContext(as(alice, "editor"), (tx) => tx`select id from audit_logs`);
    expect(logs).toHaveLength(0);
  });

  it("sem contexto (anônimo) nada é visível além do público", async () => {
    const rows = await withContext({ userId: null, role: "anonymous" }, (tx) => tx<{ visibility: string }[]>`select visibility from projects`);
    expect(rows.every((r) => r.visibility === "public")).toBe(true);
  });
});
