import type { Tx } from "../db";
import { MODEL_SEED } from "@/ai/models";
import { DEFAULT_PROMPTS } from "@/ai/prompts";
import { AiSettings } from "../ai/settings";
import { DEMO_SCENES } from "@/scene/demos";
import { validateScene } from "@/scene/validate";

/** Skills centrais (Anatomy/Teardown) com namespace — evita a colisão de nome "teardown" entre os dois repositórios. */
export const SKILL_SEED = [
  { id: "anatomy/technical-truth", namespace: "anatomy", name: "Verdade técnica e catálogo de peças", source: "https://github.com/wheresryan22/anatomy", commit: "1482e84",
    description: "Método de decomposição 'truth first': proporções reais, ordem de pintura auditável, envelopes sem popping. Base do validador geométrico e do prompt de sistema." },
  { id: "teardown-stack/layer-explode", namespace: "teardown-stack", name: "Pilha explodida em ordem de desmontagem", source: "https://github.com/gvsrusa/teardown", commit: "3af5d97",
    description: "'A pilha é a explicação': explosão ao longo do eixo de montagem, na ordem real de remoção, controlada por um único escalar e. Base de src/engine/explode.ts." },
  { id: "teardown-sim/one-input", namespace: "teardown-sim", name: "Simulação dirigida por uma entrada", source: "https://github.com/elvarofficial/teardown", commit: "a91262a",
    description: "Uma entrada dirige tudo; render(t) puro; cinemática exata de biela-manivela e articulações. Base de src/scene/kinematics.ts." },
] as const;

export const PROFILE_SEED = [
  { id: "quick", name: "Rápido", description: "Esboço conceitual, com menos peças e menos detalhe. É o perfil mais leve.", model: "claude-sonnet-5-5", effort: "low", max_tokens: 16000 },
  { id: "balanced", name: "Equilibrado", description: "Padrão: boa decomposição técnica com custo moderado.", model: "claude-opus-5-5", effort: "medium", max_tokens: 32000 },
  { id: "engineering", name: "Engenharia detalhada", description: "Mais peças, specs e cinemática cuidadosa. Mais lento e caro.", model: "claude-opus-5-5", effort: "high", max_tokens: 64000 },
] as const;

export async function seedReferenceData(tx: Tx, actorId: string | null) {
  await tx`insert into system_settings (key, value, updated_by) values ('ai', ${tx.json(AiSettings.parse({}) as never)}, ${actorId}) on conflict (key) do nothing`;

  for (const m of MODEL_SEED) {
    await tx`insert into ai_models (id, display_name, input_usd_per_mtok, output_usd_per_mtok, source, enabled)
      values (${m.id}, ${m.displayName}, ${m.input}, ${m.output}, 'seed', true)
      on conflict (id) do update set input_usd_per_mtok = coalesce(ai_models.input_usd_per_mtok, excluded.input_usd_per_mtok),
        output_usd_per_mtok = coalesce(ai_models.output_usd_per_mtok, excluded.output_usd_per_mtok)`;
  }
  for (const p of PROFILE_SEED) {
    await tx`insert into generation_profiles (id, name, description, model, effort, max_tokens)
      values (${p.id}, ${p.name}, ${p.description}, ${p.model}, ${p.effort}, ${p.max_tokens}) on conflict (id) do nothing`;
  }
  for (const [key, p] of Object.entries(DEFAULT_PROMPTS)) {
    const [t] = await tx<{ id: string; active_version_id: string | null }[]>`
      insert into prompt_templates (key, name, kind) values (${key}, ${p.name}, ${p.kind})
      on conflict (key) do update set name = excluded.name returning id, active_version_id`;
    if (!t!.active_version_id) {
      const [v] = await tx<{ id: string }[]>`insert into prompt_versions (template_id, version, content, notes, created_by)
        values (${t!.id}, 1, ${p.content}, 'versão inicial (seed)', ${actorId}) on conflict (template_id, version) do update set content = prompt_versions.content returning id`;
      await tx`update prompt_templates set active_version_id = ${v!.id} where id = ${t!.id}`;
    }
  }
  for (const s of SKILL_SEED) {
    await tx`insert into skill_registry (id, name, namespace, description, source_url, license)
      values (${s.id}, ${s.name}, ${s.namespace}, ${s.description}, ${s.source}, 'MIT') on conflict (id) do nothing`;
    await tx`insert into skill_versions (skill_id, version, upstream_commit, notes, status, approved_by, approved_at)
      values (${s.id}, '0.1.0', ${s.commit}, 'adaptação inicial revisada (análise estática do código-fonte)', 'active', ${actorId}, now())
      on conflict (skill_id, version) do nothing`;
  }
  const flags = [
    ["webgpu_renderer", false, "Renderizador WebGPU (WebGL2 é o padrão)."],
    ["knowledge_center", false, "Importação de PDFs/datasheets com RAG (Etapa 5)."],
    ["public_atlas", true, "Projetos públicos aparecem no Atlas."],
  ] as const;
  for (const [key, enabled, description] of flags) {
    await tx`insert into feature_flags (key, enabled, description) values (${key}, ${enabled}, ${description}) on conflict (key) do nothing`;
  }
}

/** Demos curadas como projetos públicos do primeiro super administrador (versão 1, source curated). */
export async function seedDemoProjects(tx: Tx, ownerId: string) {
  for (const [key, scene] of Object.entries(DEMO_SCENES)) {
    const exists = await tx`select 1 from projects p join scene_versions v on v.id = p.current_version_id where v.tsf->>'id' = ${scene.id} and p.owner_id = ${ownerId}`;
    if (exists.length) continue;
    const report = validateScene(scene);
    if (!report.scene) throw new Error(`Demo ${key} inválida`);
    const [p] = await tx<{ id: string }[]>`insert into projects (owner_id, title, description, domain, visibility, tags, license)
      values (${ownerId}, ${report.scene.title}, ${report.scene.summary}, ${report.scene.domain}, 'public', ${["demo", key]}, 'CC-BY-4.0') returning id`;
    const [v] = await tx<{ id: string }[]>`insert into scene_versions (project_id, version, tsf, validation, source, message, created_by)
      values (${p!.id}, 1, ${tx.json(report.scene as never)}, ${tx.json({ issues: report.issues, stats: report.stats } as never)}, 'curated', 'Demo curada', ${ownerId}) returning id`;
    await tx`update projects set current_version_id = ${v!.id} where id = ${p!.id}`;
  }
}
