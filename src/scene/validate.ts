/**
 * Validação em duas camadas do Technatomy Scene Format:
 *  1. estrutural (Zod) — tipos, faixas, unidades;
 *  2. semântica — integridade referencial, hierarquia acíclica, coerência geométrica,
 *     honestidade epistemológica (seção 14 da diretiva) e uma auditoria geométrica
 *     inspirada em kit/audit.mjs do Anatomy (MIT © 2026 Ryan), adaptada a AABBs 3D.
 */
import { Vector3 } from "three";
import { TechnatomyScene, type TechnatomySceneInput } from "./schema";
import { sceneBox, worldBox, worldMatrices } from "./geometry-bounds";

export type Severity = "error" | "warning" | "info";
export interface Issue {
  severity: Severity;
  code: string;
  message: string;
  path?: string;
}
export interface ValidationReport {
  ok: boolean;
  scene?: TechnatomyScene;
  issues: Issue[];
  stats?: {
    components: number;
    geometric: number;
    maxDepth: number;
    extentMm: [number, number, number];
    meanConfidence: number;
    specs: Record<string, number>;
  };
}

export function validateScene(input: unknown): ValidationReport {
  const parsed = TechnatomyScene.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      issues: parsed.error.issues.slice(0, 50).map((i) => ({
        severity: "error" as const,
        code: "schema",
        message: i.message,
        path: i.path.join("."),
      })),
    };
  }
  const scene = parsed.data;
  const issues: Issue[] = [];
  const err = (code: string, message: string, path?: string) => issues.push({ severity: "error", code, message, path });
  const warn = (code: string, message: string, path?: string) => issues.push({ severity: "warning", code, message, path });
  const info = (code: string, message: string, path?: string) => issues.push({ severity: "info", code, message, path });

  // ---------- ids únicos
  const ids = new Set<string>();
  scene.components.forEach((c, i) => {
    if (ids.has(c.id)) err("duplicate_id", `id de componente duplicado: ${c.id}`, `components.${i}.id`);
    ids.add(c.id);
  });
  const refIds = new Set(scene.references.map((r) => r.id));

  // ---------- hierarquia
  const byId = new Map(scene.components.map((c) => [c.id, c]));
  let maxDepth = 0;
  for (const c of scene.components) {
    if (c.parent === null) continue;
    if (!byId.has(c.parent)) {
      err("missing_parent", `${c.id}: pai inexistente "${c.parent}"`);
      continue;
    }
    const seen = new Set([c.id]);
    let cur: string | null = c.parent;
    let depth = 1;
    while (cur) {
      if (seen.has(cur)) {
        err("cycle", `ciclo na hierarquia envolvendo ${c.id}`);
        break;
      }
      seen.add(cur);
      cur = byId.get(cur)?.parent ?? null;
      depth++;
    }
    maxDepth = Math.max(maxDepth, depth);
  }
  if (!scene.components.some((c) => c.parent === null)) err("no_root", "nenhum componente raiz (parent = null)");

  // ---------- referências cruzadas
  scene.connections.forEach((k, i) => {
    if (!ids.has(k.from)) err("bad_ref", `conexão ${k.id}: "from" inexistente (${k.from})`, `connections.${i}`);
    if (!ids.has(k.to)) err("bad_ref", `conexão ${k.id}: "to" inexistente (${k.to})`, `connections.${i}`);
  });
  scene.animations.forEach((a, ai) =>
    a.motions.forEach((m, mi) => {
      if (!ids.has(m.component)) err("bad_ref", `animação ${a.id}: componente inexistente (${m.component})`, `animations.${ai}.motions.${mi}`);
      if (m.type === "slider_crank" && m.rodLength <= m.crankRadius)
        err("kinematics", `${m.component}: biela (${m.rodLength} mm) deve ser maior que a manivela (${m.crankRadius} mm)`);
    }),
  );
  scene.sequences.forEach((s) =>
    s.steps.forEach((st) => st.targets.forEach((t) => !ids.has(t) && err("bad_ref", `sequência ${s.id}: alvo inexistente (${t})`))),
  );

  // ---------- geometria
  scene.components.forEach((c, i) => {
    const g = c.geometry;
    if (!g) {
      if (c.category !== "assembly" && !scene.components.some((x) => x.parent === c.id))
        warn("no_geometry", `${c.id} não é montagem e não tem geometria`, `components.${i}`);
      return;
    }
    if (g.kind === "tube" && g.innerRadius >= g.outerRadius) err("geometry", `${c.id}: raio interno ≥ externo`, `components.${i}.geometry`);
    if (g.kind === "gear" && g.bore >= (g.teeth * g.module) / 2 - 1.25 * g.module)
      err("geometry", `${c.id}: furo maior que o raio de pé da engrenagem`, `components.${i}.geometry`);
    if (g.kind === "lathe" && g.profile.every((p) => p[0] === 0)) err("geometry", `${c.id}: perfil de revolução degenerado`);
  });

  // ---------- honestidade epistemológica
  const specCount: Record<string, number> = {};
  scene.components.forEach((c) =>
    c.specs.forEach((s) => {
      specCount[s.nature] = (specCount[s.nature] ?? 0) + 1;
      if (s.referenceId && !refIds.has(s.referenceId)) err("bad_ref", `${c.id}.${s.key}: referência inexistente (${s.referenceId})`);
      if ((s.nature === "datasheet" || s.nature === "measured" || s.nature === "standard") && !s.referenceId)
        warn("unsourced_claim", `${c.id}.${s.key} declarado como "${s.nature}" sem referência — trate como estimado`);
    }),
  );
  if ((scene.representation === "validated_engineering_simulation" || scene.representation === "physical_simulation") && scene.references.length === 0)
    err("unsupported_claim", `representação "${scene.representation}" exige referências e evidências; use "explanatory_animation" ou inferior`);
  if (scene.representation === "validated_engineering_simulation")
    warn("validation_claim", "simulação validada exige revisão humana registrada antes da publicação");
  if (scene.limitations.length === 0) info("no_limitations", "nenhuma limitação declarada");

  // ---------- auditoria geométrica (AABB de mundo)
  const world = worldMatrices(scene);
  const boxes = scene.components
    .map((c) => ({ c, b: worldBox(c, world.get(c.id)!) }))
    .filter((x): x is { c: (typeof scene.components)[number]; b: NonNullable<ReturnType<typeof worldBox>> } => x.b !== null);
  const ext = sceneBox(scene).getSize(new Vector3());
  const maxExt = Math.max(ext.x, ext.y, ext.z);
  if (!Number.isFinite(maxExt) || maxExt <= 0) err("empty_scene", "cena sem geometria renderizável");
  else {
    if (maxExt > 2e5) warn("scale", `extensão de ${maxExt.toFixed(0)} mm — confira as unidades (esperado mm)`);
    if (maxExt < 0.05) warn("scale", `extensão de ${maxExt.toFixed(3)} mm — confira as unidades (esperado mm)`);
    for (const { c, b } of boxes) {
      const s = b.getSize(new Vector3());
      if (Math.max(s.x, s.y, s.z) < maxExt * 1e-4) info("tiny_part", `${c.id} é ${(maxExt / Math.max(s.x, s.y, s.z)).toFixed(0)}× menor que a cena`);
    }
  }
  // peças com AABB idêntica a outra provavelmente foram duplicadas por engano
  for (let i = 0; i < boxes.length; i++)
    for (let j = i + 1; j < boxes.length; j++) {
      const A = boxes[i]!, B = boxes[j]!;
      if (A.b.min.distanceTo(B.b.min) < 1e-3 && A.b.max.distanceTo(B.b.max) < 1e-3 && A.c.geometry?.kind === B.c.geometry?.kind)
        warn("coincident", `${A.c.id} e ${B.c.id} ocupam exatamente o mesmo volume`);
    }

  const meanConfidence = scene.components.reduce((a, c) => a + c.confidence, 0) / scene.components.length;
  return {
    ok: !issues.some((i) => i.severity === "error"),
    scene,
    issues,
    stats: {
      components: scene.components.length,
      geometric: boxes.length,
      maxDepth,
      extentMm: [ext.x, ext.y, ext.z],
      meanConfidence,
      specs: specCount,
    },
  };
}

export function parseSceneOrThrow(input: TechnatomySceneInput | unknown): TechnatomyScene {
  const r = validateScene(input);
  if (!r.ok || !r.scene) throw new Error("Cena inválida: " + r.issues.filter((i) => i.severity === "error").map((i) => i.message).join("; "));
  return r.scene;
}
