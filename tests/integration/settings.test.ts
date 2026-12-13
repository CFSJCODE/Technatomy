/**
 * Alteração das configurações de IA pelo Control Center, contra Postgres real: o que a regra de gravação
 * (updateAiSettings) grava, o que ela recusa e o que fica na trilha de auditoria. Tudo passa pela RLS no contexto
 * de quem age (administrador ou editor), não pelo contexto de sistema, por isso um mock de banco não verificaria
 * nada. A rota em si (origem, sessão, permissão do papel, corpo do pedido) está em settings-route.test.ts.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import * as auditModule from "@/server/audit";
import { asSystem } from "@/server/db";
import { getAiSettings, updateAiSettings } from "@/server/ai/settings";
import type { Actor } from "@/server/projects";
import { seedReferenceData } from "@/server/seed";
import { closeDb, createUser, resetDb } from "./helpers";

let admin: Actor;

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
  admin = { id: await createUser("admin@test.local", "admin"), role: "admin" };
});

// Cada teste parte do cadastro-semente (3 perfis habilitados: quick, balanced, engineering), das nove
// configurações personalizadas e de uma trilha de auditoria vazia.
beforeEach(async () => {
  await asSystem(async (tx) => {
    await tx`truncate generation_profiles, ai_models, audit_logs, system_settings`;
    await seedReferenceData(tx, null);
    await tx`update system_settings set value = ${tx.json(CUSTOM)}, updated_by = null, updated_at = now() - interval '1 hour' where key = 'ai'`;
  });
});
afterAll(closeDb);

const row = async () =>
  (await asSystem((tx) => tx<{ value: Record<string, unknown>; updated_by: string | null; updated_at: string }[]>`
    select value, updated_by, updated_at::text as updated_at from system_settings where key = 'ai'`))[0];
const stored = async () => (await row())?.value;

const trail = () => asSystem((tx) => tx<{ action: string; actor_id: string | null; target_type: string | null; target_id: string | null; ip: string | null; details: unknown }[]>`
  select action, actor_id, target_type, target_id, host(ip) as ip, details from audit_logs order by id`);

const untouched = async () => {
  expect(await stored()).toEqual(CUSTOM);
  expect(await trail()).toEqual([]);
};

describe("alteração das configurações de IA", () => {
  it("o administrador altera várias configurações de uma vez, e a auditoria guarda de onde para onde", async () => {
    const result = await updateAiSettings(admin, { language: "espanhol", monthlyBudgetUsd: 200, defaultProfile: "quick" }, "203.0.113.9");

    // a lista segue a ordem em que as configurações são declaradas, não a ordem do pedido
    expect(result).toEqual({
      ai: { ...CUSTOM, defaultProfile: "quick", monthlyBudgetUsd: 200, language: "espanhol" },
      changed: ["defaultProfile", "monthlyBudgetUsd", "language"],
    });
    expect(await row()).toMatchObject({ value: { ...CUSTOM, defaultProfile: "quick", monthlyBudgetUsd: 200, language: "espanhol" }, updated_by: admin.id });
    expect(await trail()).toEqual([{
      action: "settings.updated", actor_id: admin.id, target_type: "system_setting", target_id: "ai", ip: "203.0.113.9",
      details: { changes: {
        defaultProfile: { from: "engineering", to: "quick" }, monthlyBudgetUsd: { from: 75.5, to: 200 }, language: { from: "inglês", to: "espanhol" },
      } },
    }]);
    // o que o resto do sistema lê é o que ficou guardado
    expect(await asSystem(getAiSettings)).toEqual({ ...CUSTOM, defaultProfile: "quick", monthlyBudgetUsd: 200, language: "espanhol" });
  });

  it("um pedido que repete valores guardados altera e registra só o que mudou de fato", async () => {
    // é o que chega de um formulário que manda todos os campos: um novo e os outros iguais aos guardados
    const result = await updateAiSettings(admin, { ...CUSTOM, alertAtPercent: 90 });

    expect(result).toEqual({ ai: { ...CUSTOM, alertAtPercent: 90 }, changed: ["alertAtPercent"] });
    expect((await trail()).map((t) => t.details)).toEqual([{ changes: { alertAtPercent: { from: 60, to: 90 } } }]);
  });

  it("recusa um pedido sem nenhuma configuração, sem gravar nem registrar nada", async () => {
    await expect(updateAiSettings(admin, {})).rejects.toMatchObject({ status: 400, code: "empty_patch" });
    await expect(updateAiSettings(admin, { maxRetries: undefined })).rejects.toMatchObject({ status: 400, code: "empty_patch" });
    await untouched();
  });

  it("valores iguais aos guardados não gravam nem registram nada", async () => {
    const before = await row();

    expect(await updateAiSettings(admin, { maxRetries: 1, language: "inglês" })).toEqual({ ai: CUSTOM, changed: [] });

    expect(await row()).toEqual(before);
    expect(await trail()).toEqual([]);
  });

  it("recusa como perfil padrão um perfil que não existe ou que está desabilitado", async () => {
    await asSystem((tx) => tx`update generation_profiles set enabled = false where id = 'quick'`);

    await expect(updateAiSettings(admin, { defaultProfile: "nao-existe" })).rejects.toMatchObject({ status: 400, code: "bad_default_profile" });
    await expect(updateAiSettings(admin, { defaultProfile: "quick", maxRetries: 3 })).rejects.toMatchObject({ status: 400, code: "bad_default_profile" });
    await untouched();
  });

  it("com o perfil padrão desabilitado depois, as outras configurações continuam podendo ser alteradas", async () => {
    await asSystem((tx) => tx`update generation_profiles set enabled = false where id = 'engineering'`);

    expect((await updateAiSettings(admin, { monthlyBudgetUsd: 10 })).changed).toEqual(["monthlyBudgetUsd"]);
    // o perfil guardado pode vir repetido no pedido: quem não o trocou não é recusado por causa dele
    expect((await updateAiSettings(admin, { defaultProfile: "engineering", maxRetries: 0 })).changed).toEqual(["maxRetries"]);
    expect(await stored()).toEqual({ ...CUSTOM, monthlyBudgetUsd: 10, maxRetries: 0 });
  });

  it("uma configuração que não está guardada continua valendo o padrão e só passa a ser guardada quando é alterada", async () => {
    // uma linha gravada antes de a configuração existir: só duas das nove
    await asSystem((tx) => tx`update system_settings set value = ${tx.json({ monthlyBudgetUsd: 75.5, language: "inglês" })} where key = 'ai'`);

    const result = await updateAiSettings(admin, { maxRetries: 4, alertAtPercent: 80 });

    // 80 é o padrão do alerta: o valor em vigor não mudou, então nada sobre ele é gravado nem registrado
    expect(result.changed).toEqual(["maxRetries"]);
    expect(result.ai).toMatchObject({ maxRetries: 4, alertAtPercent: 80, timeoutMs: 600_000, monthlyBudgetUsd: 75.5, language: "inglês" });
    expect(await stored()).toEqual({ monthlyBudgetUsd: 75.5, language: "inglês", maxRetries: 4 });
    expect((await trail()).map((t) => t.details)).toEqual([{ changes: { maxRetries: { from: 2, to: 4 } } }]);
  });

  it("sem nenhuma linha guardada, a primeira alteração cria a linha só com o que foi alterado", async () => {
    await asSystem((tx) => tx`delete from system_settings where key = 'ai'`);

    expect((await updateAiSettings(admin, { perUserDailyJobs: 5 })).changed).toEqual(["perUserDailyJobs"]);

    expect(await row()).toMatchObject({ value: { perUserDailyJobs: 5 }, updated_by: admin.id });
    expect((await trail()).map((t) => t.details)).toEqual([{ changes: { perUserDailyJobs: { from: 20, to: 5 } } }]);
  });

  it("duas gravações simultâneas em configurações diferentes ficam as duas gravadas", async () => {
    // Sem uma trava, as duas leem o valor antigo, e a segunda a gravar devolve a configuração da primeira ao
    // valor anterior. Várias rodadas porque a ordem de chegada ao banco varia de uma para outra.
    for (let round = 0; round < 8; round++) {
      await asSystem((tx) => tx`update system_settings set value = ${tx.json(CUSTOM)} where key = 'ai'`);

      const results = await Promise.all([updateAiSettings(admin, { maxRetries: 4 }), updateAiSettings(admin, { perUserDailyJobs: 50 })]);

      expect(results.map((r) => r.changed)).toEqual([["maxRetries"], ["perUserDailyJobs"]]);
      expect(await stored()).toEqual({ ...CUSTOM, maxRetries: 4, perUserDailyJobs: 50 });
    }
  });

  it("sem nenhuma linha guardada, duas gravações simultâneas também ficam as duas gravadas", async () => {
    // aqui não existe linha para travar: a trava precisa valer mesmo assim
    for (let round = 0; round < 8; round++) {
      await asSystem((tx) => tx`delete from system_settings where key = 'ai'`);

      await Promise.all([updateAiSettings(admin, { maxRetries: 4 }), updateAiSettings(admin, { perUserDailyJobs: 50 })]);

      expect(await stored()).toEqual({ maxRetries: 4, perUserDailyJobs: 50 });
    }
  });

  it("duas gravações simultâneas na mesma configuração: a última vence e a auditoria encadeia de onde para onde", async () => {
    for (let round = 0; round < 8; round++) {
      await asSystem(async (tx) => {
        await tx`update system_settings set value = ${tx.json(CUSTOM)} where key = 'ai'`;
        await tx`truncate audit_logs`;
      });

      await Promise.all([updateAiSettings(admin, { maxRetries: 3 }), updateAiSettings(admin, { maxRetries: 5 })]);

      const steps = (await trail()).map((t) => (t.details as { changes: { maxRetries: { from: number; to: number } } }).changes.maxRetries);
      expect(steps).toHaveLength(2);
      expect(steps[0]!.from).toBe(1);
      expect(steps[1]!.from).toBe(steps[0]!.to);
      expect((await stored())!.maxRetries).toBe(steps[1]!.to);
    }
  });

  it("se o registro de auditoria falha, a alteração não fica gravada", async () => {
    // A coluna do endereço é do tipo inet: um texto que não é endereço derruba o insert da auditoria, que roda
    // depois da gravação das configurações, na mesma transação.
    await expect(updateAiSettings(admin, { maxRetries: 4 }, "isto-nao-e-um-endereco")).rejects.toThrow();
    await untouched();
  });

  it("se a auditoria falha antes de chegar ao banco, a alteração também não fica gravada", async () => {
    // Uma consulta que falha o driver devolve por conta própria ao fim da transação, mesmo que alguém ignore o
    // erro (teste acima). Esta é a outra espécie de falha: um erro no preparo do registro, antes de qualquer
    // consulta. Aqui só a regra impede que a alteração fique gravada sem registro. A auditoria real roda em todos
    // os outros testes; este é o único que a faz falhar, e só uma vez.
    const fault = vi.spyOn(auditModule, "audit").mockRejectedValueOnce(new Error("falha no preparo do registro"));
    try {
      await expect(updateAiSettings(admin, { maxRetries: 4 })).rejects.toThrow("falha no preparo do registro");
      expect(fault).toHaveBeenCalledTimes(1);
    } finally {
      fault.mockRestore();
    }
    await untouched();
  });

  it("um editor não altera configuração: a RLS recusa a gravação de quem não administra", async () => {
    const editor: Actor = { id: await createUser(`editor-${Date.now()}@test.local`, "editor"), role: "editor" };

    await expect(updateAiSettings(editor, { monthlyBudgetUsd: 9999 })).rejects.toThrow();
    await untouched();
  });
});
