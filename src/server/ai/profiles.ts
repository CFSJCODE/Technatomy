import { withContext, type Tx } from "../db";
import { audit } from "../audit";
import { HttpError } from "../http-error";
import type { Actor } from "../projects";
import type { Effort } from "./generator";

/** O que o Control Center pode mudar num perfil de geração. Nome e descrição não são editáveis por aqui. */
export interface ProfilePatch { model?: string; effort?: Effort; maxTokens?: number; enabled?: boolean }
export type ProfileField = keyof ProfilePatch;

interface StoredProfile { model: string; effort: Effort; max_tokens: number; enabled: boolean }

/**
 * Grava as mudanças de um perfil e, na mesma transação, o registro de auditoria com o valor anterior e o novo
 * de cada campo que mudou de fato.
 */
export async function updateProfile(actor: Actor, id: string, patch: ProfilePatch, ip?: string): Promise<{ changed: ProfileField[] }> {
  const wanted = definedOnly(patch);
  if (Object.keys(wanted).length === 0) throw new HttpError(400, "empty_patch", "Nada para alterar.");

  return withContext({ userId: actor.id, role: actor.role }, async (tx) => {
    // "for update": duas gravações simultâneas no mesmo perfil não registram um "de → para" errado na auditoria
    const [cur] = await tx<StoredProfile[]>`select model, effort, max_tokens, enabled from generation_profiles where id = ${id} for update`;
    if (!cur) throw new HttpError(404, "not_found", "Perfil não encontrado.");

    const before = { model: cur.model, effort: cur.effort, maxTokens: cur.max_tokens, enabled: cur.enabled };
    const after = { ...before, ...wanted };
    const changed = (Object.keys(before) as ProfileField[]).filter((k) => before[k] !== after[k]);
    if (changed.length === 0) return { changed };

    // O modelo e o limite só são conferidos quando um dos dois muda: um perfil que ficou inconsistente depois
    // (modelo desabilitado, limite do modelo reduzido) continua podendo ser desabilitado ou ajustado.
    if (changed.includes("model") || changed.includes("maxTokens")) {
      const [model] = await tx<{ display_name: string; enabled: boolean; max_output_tokens: number | null }[]>`
        select display_name, enabled, max_output_tokens from ai_models where id = ${after.model}`;
      if (changed.includes("model") && !model?.enabled) throw new HttpError(400, "bad_model", "Modelo não cadastrado ou desabilitado.");
      if (model?.max_output_tokens != null && after.maxTokens > model.max_output_tokens) {
        throw new HttpError(400, "bad_max_tokens",
          `O modelo ${model.display_name} aceita no máximo ${model.max_output_tokens.toLocaleString("pt-BR")} tokens de saída.`);
      }
    }

    await tx`update generation_profiles set model = ${after.model}, effort = ${after.effort}, max_tokens = ${after.maxTokens},
      enabled = ${after.enabled}, updated_at = now() where id = ${id}`;
    await audit(tx, {
      actorId: actor.id, action: "profile.updated", targetType: "generation_profile", targetId: id, ip,
      details: { changes: Object.fromEntries(changed.map((k) => [k, { from: before[k], to: after[k] }])) },
    });
    return { changed };
  });
}

/** Um campo ausente e um campo `undefined` são a mesma coisa: "não mexa". */
function definedOnly(patch: ProfilePatch): ProfilePatch {
  return Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined));
}

export interface AdminProfile { id: string; name: string; description: string; model: string; effort: Effort; maxTokens: number; enabled: boolean }
export interface AdminModel { id: string; name: string; enabled: boolean; inputPrice: number | null; outputPrice: number | null; maxOutputTokens: number | null }

/**
 * O que a seção "Perfis de geração" do Control Center mostra. `tx` é o contexto de quem administra: a RLS só
 * entrega perfis e modelos desabilitados a administradores (os demais papéis veem apenas os habilitados).
 * Os perfis saem por identificador, uma ordem que não muda quando um valor é editado; os modelos, do mais
 * barato ao mais caro pela saída, com os sem preço cadastrado no fim.
 */
export async function listProfilesForAdmin(tx: Tx): Promise<{ profiles: AdminProfile[]; models: AdminModel[] }> {
  const profiles = await tx<AdminProfile[]>`
    select id, name, description, model, effort, max_tokens as "maxTokens", enabled from generation_profiles order by id`;
  const models = await tx<AdminModel[]>`
    select id, display_name as name, enabled, input_usd_per_mtok::float8 as "inputPrice", output_usd_per_mtok::float8 as "outputPrice",
      max_output_tokens as "maxOutputTokens"
    from ai_models order by output_usd_per_mtok nulls last, display_name`;
  return { profiles: [...profiles], models: [...models] };
}
