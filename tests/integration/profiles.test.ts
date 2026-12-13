/**
 * Edição dos perfis de geração pelo Control Center, contra Postgres real: o que a regra de edição
 * (updateProfile) grava, o que ela recusa, o que fica na trilha de auditoria e o que a tela lê. Tudo passa pela
 * RLS no contexto de quem age (administrador ou editor), não pelo contexto de sistema, por isso um mock de
 * banco não verificaria nada. A rota em si (origem, sessão, permissão do papel, corpo do pedido) está em
 * profiles-route.test.ts.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { asSystem, withContext } from "@/server/db";
import { listProfilesForAdmin, updateProfile } from "@/server/ai/profiles";
import { MAX_TOKENS, MIN_TOKENS } from "@/lib/profile-form";
import type { Actor } from "@/server/projects";
import { seedReferenceData } from "@/server/seed";
import { closeDb, createUser, resetDb } from "./helpers";

let admin: Actor;

beforeAll(async () => {
  await resetDb();
  admin = { id: await createUser("admin@test.local", "admin"), role: "admin" };
});

// Cada teste parte do cadastro-semente: 3 perfis habilitados (quick, balanced, engineering) e 4 modelos com preço.
beforeEach(async () => {
  await asSystem(async (tx) => {
    await tx`truncate generation_profiles, ai_models, audit_logs`;
    await seedReferenceData(tx, null);
  });
});
afterAll(closeDb);

const stored = async (id: string) =>
  (await asSystem((tx) => tx<{ model: string; effort: string; max_tokens: number; enabled: boolean }[]>`
    select model, effort, max_tokens, enabled from generation_profiles where id = ${id}`))[0];

const trail = () => asSystem((tx) => tx<{ action: string; actor_id: string | null; target_type: string | null; target_id: string | null; ip: string | null; details: unknown }[]>`
  select action, actor_id, target_type, target_id, host(ip) as ip, details from audit_logs order by id`);

describe("edição de perfis de geração", () => {
  it("o administrador altera modelo, esforço, limite e estado, e a auditoria guarda de onde para onde", async () => {
    const result = await updateProfile(admin, "quick", { model: "claude-haiku-5-5", effort: "medium", maxTokens: 20000, enabled: false }, "203.0.113.9");

    expect(result).toEqual({ changed: ["model", "effort", "maxTokens", "enabled"] });
    expect(await stored("quick")).toEqual({ model: "claude-haiku-5-5", effort: "medium", max_tokens: 20000, enabled: false });
    expect(await trail()).toEqual([{
      action: "profile.updated", actor_id: admin.id, target_type: "generation_profile", target_id: "quick", ip: "203.0.113.9",
      details: { changes: {
        model: { from: "claude-sonnet-5-5", to: "claude-haiku-5-5" }, effort: { from: "low", to: "medium" },
        maxTokens: { from: 16000, to: 20000 }, enabled: { from: true, to: false },
      } },
    }]);
  });

  it("altera só o campo pedido e deixa os outros como estavam", async () => {
    const result = await updateProfile(admin, "balanced", { effort: "high" });

    expect(result).toEqual({ changed: ["effort"] });
    expect(await stored("balanced")).toEqual({ model: "claude-opus-5-5", effort: "high", max_tokens: 32000, enabled: true });
    expect((await trail()).map((t) => t.details)).toEqual([{ changes: { effort: { from: "medium", to: "high" } } }]);
    // os outros perfis não são tocados
    expect(await stored("quick")).toEqual({ model: "claude-sonnet-5-5", effort: "low", max_tokens: 16000, enabled: true });
  });

  it("um pedido que repete valores gravados altera e registra só o campo que mudou de fato", async () => {
    // é o que chega de um formulário que manda os quatro campos: três iguais aos gravados e um novo
    const result = await updateProfile(admin, "balanced", { model: "claude-opus-5-5", effort: "high", maxTokens: 32000, enabled: true });

    expect(result).toEqual({ changed: ["effort"] });
    expect((await trail()).map((t) => t.details)).toEqual([{ changes: { effort: { from: "medium", to: "high" } } }]);
  });

  it("recusa um pedido sem nenhum campo, sem registrar nada", async () => {
    await expect(updateProfile(admin, "quick", {})).rejects.toMatchObject({ status: 400, code: "empty_patch" });
    await expect(updateProfile(admin, "quick", { effort: undefined })).rejects.toMatchObject({ status: 400, code: "empty_patch" });
    expect(await trail()).toEqual([]);
  });

  it("valores iguais aos gravados não gravam nem registram nada", async () => {
    const updatedAt = () => asSystem(async (tx) => (await tx<{ t: string }[]>`select updated_at::text as t from generation_profiles where id = 'balanced'`)[0]!.t);
    const before = await updatedAt();

    expect(await updateProfile(admin, "balanced", { effort: "medium", maxTokens: 32000, enabled: true })).toEqual({ changed: [] });

    expect(await updatedAt()).toBe(before);
    expect(await trail()).toEqual([]);
  });

  it("recusa um modelo que não está no catálogo ou que está desabilitado", async () => {
    await asSystem((tx) => tx`insert into ai_models (id, display_name, enabled) values ('claude-legado', 'Claude Legado', false)`);

    await expect(updateProfile(admin, "quick", { model: "nao-existe" })).rejects.toMatchObject({ status: 400, code: "bad_model" });
    await expect(updateProfile(admin, "quick", { model: "claude-legado", effort: "high" })).rejects.toMatchObject({ status: 400, code: "bad_model" });

    expect(await stored("quick")).toEqual({ model: "claude-sonnet-5-5", effort: "low", max_tokens: 16000, enabled: true });
    expect(await trail()).toEqual([]);
  });

  it("recusa um limite acima do que o modelo aceita", async () => {
    await asSystem((tx) => tx`update ai_models set max_output_tokens = 8000 where id = 'claude-sonnet-5-5'`);

    await expect(updateProfile(admin, "quick", { maxTokens: 8001 })).rejects.toMatchObject({ status: 400, code: "bad_max_tokens" });
    expect(await updateProfile(admin, "quick", { maxTokens: 8000 })).toEqual({ changed: ["maxTokens"] });
    expect((await stored("quick"))!.max_tokens).toBe(8000);
  });

  it("recusa a troca para um modelo que não comporta o limite já gravado", async () => {
    await asSystem((tx) => tx`update ai_models set max_output_tokens = 8000 where id = 'claude-haiku-5-5'`);

    // "engineering" guarda 64.000 tokens: trocar só o modelo deixaria o perfil acima do que o modelo aceita
    await expect(updateProfile(admin, "engineering", { model: "claude-haiku-5-5" })).rejects.toMatchObject({ status: 400, code: "bad_max_tokens" });
    expect((await stored("engineering"))!.model).toBe("claude-opus-5-5");
    expect(await updateProfile(admin, "engineering", { model: "claude-haiku-5-5", maxTokens: 8000 })).toEqual({ changed: ["model", "maxTokens"] });
  });

  it("um modelo sem limite cadastrado aceita qualquer limite da faixa do perfil", async () => {
    // o cadastro-semente não traz o limite de saída dos modelos; ele só chega pela sincronização com a Models API
    expect(await updateProfile(admin, "quick", { maxTokens: 128000 })).toEqual({ changed: ["maxTokens"] });
  });

  it("um perfil que já está acima do limite do modelo ainda pode ser desabilitado", async () => {
    await asSystem((tx) => tx`update ai_models set max_output_tokens = 8000 where id = 'claude-sonnet-5-5'`);

    expect(await updateProfile(admin, "quick", { enabled: false })).toEqual({ changed: ["enabled"] });
    expect((await stored("quick"))!.enabled).toBe(false);
  });

  it("o limite gravado pode vir repetido no pedido que desabilita um perfil acima do limite do modelo", async () => {
    await asSystem((tx) => tx`update ai_models set max_output_tokens = 8000 where id = 'claude-sonnet-5-5'`);

    expect(await updateProfile(admin, "quick", { maxTokens: 16000, enabled: false })).toEqual({ changed: ["enabled"] });
    expect((await stored("quick"))!.enabled).toBe(false);
  });

  it("um perfil cujo modelo foi desabilitado depois continua editável nos outros campos", async () => {
    await asSystem((tx) => tx`update ai_models set enabled = false where id = 'claude-sonnet-5-5'`);

    // o limite passa pela mesma conferência do modelo; ela não pode recusar um modelo que o pedido não trocou
    expect(await updateProfile(admin, "quick", { effort: "medium", maxTokens: 20000 })).toEqual({ changed: ["effort", "maxTokens"] });
  });

  it("o modelo gravado que foi desabilitado pode vir repetido no pedido que muda o limite", async () => {
    await asSystem((tx) => tx`update ai_models set enabled = false where id = 'claude-sonnet-5-5'`);

    expect(await updateProfile(admin, "quick", { model: "claude-sonnet-5-5", maxTokens: 20000 })).toEqual({ changed: ["maxTokens"] });
  });

  it("duas gravações simultâneas em campos diferentes do mesmo perfil ficam as duas gravadas", async () => {
    // Sem a trava da linha, as duas leem o perfil antigo, e a segunda a gravar devolve o campo da primeira ao
    // valor anterior. Várias rodadas porque a ordem de chegada ao banco varia de uma para outra.
    for (let round = 0; round < 8; round++) {
      await asSystem((tx) => tx`update generation_profiles set effort = 'medium', max_tokens = 32000 where id = 'balanced'`);

      const results = await Promise.all([
        updateProfile(admin, "balanced", { effort: "max" }),
        updateProfile(admin, "balanced", { maxTokens: 40000 }),
      ]);

      expect(results).toEqual([{ changed: ["effort"] }, { changed: ["maxTokens"] }]);
      expect(await stored("balanced")).toEqual({ model: "claude-opus-5-5", effort: "max", max_tokens: 40000, enabled: true });
    }
  });

  it("duas gravações simultâneas no mesmo campo: a última vence e a auditoria encadeia de onde para onde", async () => {
    for (let round = 0; round < 8; round++) {
      await asSystem(async (tx) => {
        await tx`update generation_profiles set effort = 'medium' where id = 'balanced'`;
        await tx`truncate audit_logs`;
      });

      await Promise.all([updateProfile(admin, "balanced", { effort: "high" }), updateProfile(admin, "balanced", { effort: "max" })]);

      const steps = (await trail()).map((t) => (t.details as { changes: { effort: { from: string; to: string } } }).changes.effort);
      expect(steps).toHaveLength(2);
      expect(steps[0]!.from).toBe("medium");
      expect(steps[1]!.from).toBe(steps[0]!.to);
      expect((await stored("balanced"))!.effort).toBe(steps[1]!.to);
    }
  });

  it("se o registro de auditoria falha, a alteração do perfil não fica gravada", async () => {
    // A coluna do endereço é do tipo inet: um texto que não é endereço derruba o insert da auditoria, que roda
    // depois do update do perfil, na mesma transação.
    await expect(updateProfile(admin, "quick", { enabled: false }, "isto-nao-e-um-endereco")).rejects.toThrow();

    expect((await stored("quick"))!.enabled).toBe(true);
    expect(await trail()).toEqual([]);
  });

  it("responde 404 para um perfil que não existe", async () => {
    await expect(updateProfile(admin, "nao-existe", { enabled: false })).rejects.toMatchObject({ status: 404, code: "not_found" });
    expect(await trail()).toEqual([]);
  });

  it("um editor não altera perfil: a RLS esconde a linha de quem não administra", async () => {
    const editor: Actor = { id: await createUser(`editor-${Date.now()}@test.local`, "editor"), role: "editor" };

    await expect(updateProfile(editor, "quick", { enabled: false })).rejects.toMatchObject({ status: 404, code: "not_found" });

    expect(await stored("quick")).toEqual({ model: "claude-sonnet-5-5", effort: "low", max_tokens: 16000, enabled: true });
    expect(await trail()).toEqual([]);
  });
});

describe("a faixa do limite de tokens", () => {
  it("a coluna do banco aceita exatamente a faixa de MIN_TOKENS a MAX_TOKENS que o formulário e a rota usam", async () => {
    const write = (n: number) => asSystem((tx) => tx`update generation_profiles set max_tokens = ${n} where id = 'quick'`);

    await write(MIN_TOKENS);
    await write(MAX_TOKENS);
    // 23514 é a violação de "check" do PostgreSQL
    await expect(write(MIN_TOKENS - 1)).rejects.toMatchObject({ code: "23514" });
    await expect(write(MAX_TOKENS + 1)).rejects.toMatchObject({ code: "23514" });
  });
});

describe("o que a seção de perfis do Control Center lê", () => {
  it("todos os perfis, também os desabilitados, e o catálogo de modelos do mais barato ao mais caro", async () => {
    await asSystem(async (tx) => {
      await tx`update generation_profiles set enabled = false, description = 'Descrição de teste' where id = 'engineering'`;
      await tx`insert into ai_models (id, display_name, enabled, max_output_tokens) values ('claude-legado', 'Claude Legado', false, 8192)`;
    });

    const view = await withContext({ userId: admin.id, role: "admin" }, listProfilesForAdmin);

    expect(view.profiles.map(({ description: _description, ...rest }) => rest)).toEqual([
      { id: "balanced", name: "Equilibrado", model: "claude-opus-5-5", effort: "medium", maxTokens: 32000, enabled: true },
      { id: "engineering", name: "Engenharia detalhada", model: "claude-opus-5-5", effort: "high", maxTokens: 64000, enabled: false },
      { id: "quick", name: "Rápido", model: "claude-sonnet-5-5", effort: "low", maxTokens: 16000, enabled: true },
    ]);
    expect(view.profiles[1]!.description).toBe("Descrição de teste");
    // um modelo sem preço cadastrado vai para o fim; o desabilitado continua na lista (a tela decide o que oferecer)
    expect(view.models).toEqual([
      { id: "claude-haiku-5-5", name: "Claude Haiku 5.5", enabled: true, inputPrice: 0.1, outputPrice: 0.5, maxOutputTokens: null },
      { id: "claude-sonnet-5-5", name: "Claude Sonnet 5.5", enabled: true, inputPrice: 2, outputPrice: 10, maxOutputTokens: null },
      { id: "claude-opus-5-5", name: "Claude Opus 5.5", enabled: true, inputPrice: 4, outputPrice: 20, maxOutputTokens: null },
      { id: "claude-fable-5-2", name: "Claude Fable 5.2", enabled: true, inputPrice: 8, outputPrice: 40, maxOutputTokens: null },
      { id: "claude-legado", name: "Claude Legado", enabled: false, inputPrice: null, outputPrice: null, maxOutputTokens: 8192 },
    ]);
  });
});
