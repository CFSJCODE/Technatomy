/**
 * Fluxos de projeto no papel de editor (o usuário comum da plataforma) contra Postgres real:
 * criar, editar, excluir (lixeira) e a trilha de auditoria gravada na mesma transação.
 * Estes caminhos passam pelas políticas de RLS, então um mock de banco não os verificaria.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { asSystem, withContext, type DbContext } from "@/server/db";
import { claimNextJob, type ClaimedJob } from "@/server/ai/jobs";
import { failJob, PipelineError } from "@/server/ai/pipeline";
import { createProject, softDeleteProject, updateProject, type Actor } from "@/server/projects";
import { pendingMigrations } from "@/server/schema-level";
import { runHealthChecks } from "@/server/health";
import { closeDb, createUser, resetDb } from "./helpers";

let alice: Actor, bob: Actor, admin: Actor;

beforeAll(async () => {
  await resetDb();
  alice = { id: await createUser("alice@test.local", "editor"), role: "editor" };
  bob = { id: await createUser("bob@test.local", "editor"), role: "editor" };
  admin = { id: await createUser("admin@test.local", "admin"), role: "admin" };
});
afterAll(closeDb);

const ctx = (a: Actor | null, trash = false): DbContext => ({ userId: a?.id ?? null, role: a?.role ?? "anonymous", trash });
const sees = async (a: Actor | null, projectId: string, trash = false) =>
  (await withContext(ctx(a, trash), (tx) => tx`select id from projects where id = ${projectId}`)).length === 1;

describe("projetos no papel de editor", () => {
  it("editor cria projeto e a auditoria é gravada na mesma transação", async () => {
    const id = await createProject(alice, { title: "Redutor planetário" }, "203.0.113.7");
    expect(await sees(alice, id)).toBe(true);
    expect(await sees(bob, id)).toBe(false);
    const logs = await asSystem((tx) => tx<{ action: string; actor_id: string; ip: string }[]>`
      select action, actor_id, host(ip) as ip from audit_logs where target_id = ${id}`);
    expect(logs).toEqual([{ action: "project.created", actor_id: alice.id, ip: "203.0.113.7" }]);
  });

  it("ninguém grava auditoria em nome de outro, e só administradores leem a trilha", async () => {
    await expect(withContext(ctx(bob), (tx) => tx`insert into audit_logs (actor_id, action) values (${alice.id}, 'forjado')`))
      .rejects.toThrow(/row-level security/);
    await expect(withContext(ctx(null), (tx) => tx`insert into audit_logs (actor_id, action) values (null, 'anônimo')`))
      .rejects.toThrow(/row-level security/);
    expect(await withContext(ctx(alice), (tx) => tx`select id from audit_logs`)).toHaveLength(0);
    expect((await withContext(ctx(admin), (tx) => tx`select id from audit_logs`)).length).toBeGreaterThan(0);
  });

  it("o dono edita; outro usuário e o administrador não reescrevem o projeto", async () => {
    const id = await createProject(alice, { title: "Antes" });
    await updateProject(alice, id, { title: "Depois", visibility: "public", tags: ["motor"] });
    const [p] = await withContext(ctx(null), (tx) => tx<{ title: string; visibility: string; tags: string[] }[]>`
      select title, visibility, tags from projects where id = ${id}`);
    expect(p).toEqual({ title: "Depois", visibility: "public", tags: ["motor"] });
    await expect(updateProject(bob, id, { title: "invadido" })).rejects.toMatchObject({ status: 404 });
    await expect(updateProject(admin, id, { title: "moderado" })).rejects.toMatchObject({ status: 404 });
    const [after] = await asSystem((tx) => tx<{ title: string }[]>`select title from projects where id = ${id}`);
    expect(after!.title).toBe("Depois");
  });

  it("não aceita como versão atual uma versão de outro projeto", async () => {
    const mine = await createProject(alice, { title: "Meu" });
    const other = await createProject(alice, { title: "Outro" });
    const [v] = await withContext(ctx(alice), (tx) => tx<{ id: string }[]>`
      insert into scene_versions (project_id, version, tsf, validation, source) values (${other}, 1, '{}', '{}', 'manual') returning id`);
    await expect(updateProject(alice, mine, { currentVersionId: v!.id })).rejects.toMatchObject({ status: 400, code: "bad_version" });
  });
});

describe("exclusão de projeto (lixeira)", () => {
  it("o dono exclui: o projeto some para o dono, para o público e para o administrador", async () => {
    const id = await createProject(alice, { title: "Para excluir" });
    await updateProject(alice, id, { visibility: "public" });
    expect(await sees(null, id)).toBe(true);

    await softDeleteProject(alice, id, "203.0.113.9");

    expect(await sees(alice, id)).toBe(false);
    expect(await sees(null, id)).toBe(false);
    expect(await sees(admin, id)).toBe(false);
    const logs = await asSystem((tx) => tx<{ action: string }[]>`select action from audit_logs where target_id = ${id} order by id`);
    expect(logs.map((l) => l.action)).toEqual(["project.created", "project.updated", "project.deleted"]);
  });

  it("a exclusão é lógica: a linha fica na lixeira, visível só ao dono e ao administrador que pedirem esse escopo", async () => {
    const id = await createProject(alice, { title: "Na lixeira" });
    await softDeleteProject(alice, id);
    expect(await sees(alice, id, true)).toBe(true);
    expect(await sees(admin, id, true)).toBe(true);
    expect(await sees(bob, id, true)).toBe(false);
    expect(await sees(null, id, true)).toBe(false);
    // excluir de novo não encontra nada (e não renova a data de exclusão)
    await expect(softDeleteProject(alice, id)).rejects.toMatchObject({ status: 404 });
  });

  it("outro usuário não exclui projeto alheio; o administrador exclui (moderação)", async () => {
    const id = await createProject(alice, { title: "Da Alice" });
    await expect(softDeleteProject(bob, id)).rejects.toMatchObject({ status: 404 });
    expect(await sees(alice, id)).toBe(true);
    await softDeleteProject(admin, id);
    expect(await sees(alice, id)).toBe(false);
  });

  it("excluir cancela a geração que ainda estava na fila e preserva a que já terminou", async () => {
    const id = await createProject(alice, { title: "Com geração pendente" });
    await asSystem((tx) => tx`insert into generation_jobs (project_id, user_id, prompt, mode, status) values
      (${id}, ${alice.id}, 'motor de passo NEMA 17', 'create', 'succeeded'),
      (${id}, ${alice.id}, 'adicionar o encoder', 'refine', 'queued')`);

    await softDeleteProject(alice, id);

    const jobs = await asSystem((tx) => tx<{ status: string; error: string | null }[]>`
      select status, error from generation_jobs where project_id = ${id} order by created_at, status`);
    expect(jobs.map((j) => j.status).sort()).toEqual(["cancelled", "succeeded"]);
    expect(jobs.find((j) => j.status === "cancelled")!.error).toMatch(/exclu/i);
    // nada sobra na fila para gastar créditos de IA
    expect(await claimNextJob("teste")).toBeNull();
  });

  it("uma geração em andamento que falha de forma transitória não volta para a fila se o projeto foi excluído", async () => {
    const running = async (title: string) => {
      const projectId = await createProject(alice, { title });
      const [job] = await asSystem((tx) => tx<ClaimedJob[]>`
        insert into generation_jobs (project_id, user_id, prompt, mode, status, attempts, max_attempts, locked_by, locked_at)
        values (${projectId}, ${alice.id}, 'bomba de engrenagens', 'create', 'running', 1, 2, 'teste', now())
        returning id, project_id, user_id, prompt, mode, base_version_id, profile, attempts, max_attempts`);
      return job!;
    };
    const status = async (jobId: string) =>
      (await asSystem((tx) => tx<{ status: string }[]>`select status from generation_jobs where id = ${jobId}`))[0]!.status;
    const transient = new PipelineError("529 sobrecarga do provedor", true);

    // controle: com o projeto de pé, o erro transitório devolve o job à fila
    const kept = await running("Continua existindo");
    await failJob(kept, transient);
    expect(await status(kept.id)).toBe("queued");

    const gone = await running("Excluído no meio da geração");
    await softDeleteProject(alice, gone.project_id);
    expect(await status(gone.id)).toBe("running"); // a chamada em andamento não é interrompida
    await failJob(gone, transient);
    expect(await status(gone.id)).toBe("failed");

    await asSystem((tx) => tx`update generation_jobs set status = 'cancelled' where id = ${kept.id}`);
  });

  it("sem o escopo de lixeira o próprio banco recusa a exclusão lógica", async () => {
    // Documenta o comportamento do PostgreSQL que motivou o escopo: num UPDATE com WHERE,
    // a política de SELECT também vale para a linha nova, e a leitura normal exige deleted_at is null.
    const id = await createProject(alice, { title: "Intacto" });
    await expect(withContext(ctx(alice), (tx) => tx`update projects set deleted_at = now() where id = ${id}`))
      .rejects.toThrow(/row-level security/);
    expect(await sees(alice, id)).toBe(true);
  });

  it("num banco que ainda não recebeu a migração da lixeira, a exclusão explica o que falta em vez de dar erro interno", async () => {
    const id = await createProject(alice, { title: "Banco atrás do código" });
    expect(await asSystem(pendingMigrations)).toEqual([]);
    // reproduz o banco desatualizado: remove a política e a recria ao final a partir da própria definição guardada no catálogo
    const [policy] = await asSystem((tx) => tx<{ qual: string }[]>`
      select qual from pg_policies where tablename = 'projects' and policyname = 'projects_read_trash'`);
    await asSystem((tx) => tx`drop policy projects_read_trash on projects`);
    try {
      await expect(softDeleteProject(alice, id)).rejects.toMatchObject({ status: 503, code: "schema_outdated" });
      expect(await sees(alice, id)).toBe(true);
      expect(await asSystem(pendingMigrations)).toEqual([{ name: "0003_user_flows_rls", unlocks: "exclusão de projetos" }]);
      const health = (await runHealthChecks()).find((c) => c.id === "migrations")!;
      expect(health.ok).toBe(false);
      expect(health.detail).toContain("0003_user_flows_rls");
    } finally {
      await asSystem((tx) => tx.unsafe(`create policy projects_read_trash on projects for select using (${policy!.qual})`));
    }
    expect((await runHealthChecks()).find((c) => c.id === "migrations")).toMatchObject({ ok: true });
    await softDeleteProject(alice, id);
    expect(await sees(alice, id)).toBe(false);
  });
});
