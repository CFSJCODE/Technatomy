/**
 * Compilador determinístico TSF-G → TSF. Nenhuma decisão aqui depende da IA:
 *  - normaliza e deduplica ids, reescrevendo todas as referências;
 *  - descarta referências pendentes (o validador ainda as reportaria) e valores não finitos;
 *  - impõe limites de cardinalidade (o schema da API não os carrega);
 *  - traduz os valores marcadores do TSF-G ("", [], {kind:"none"}, -1) em ausência no TSF;
 *  - marca toda peça como inferred=true (gerada por IA).
 */
import type { GeneratedGeometry, GeneratedScene } from "./generation-schema";
import { TSF_VERSION, type Motion, type TechnatomySceneInput, type Vec3 } from "@/scene/schema";

const LIMITS = { components: 600, instances: 512, specs: 40, motions: 400, animations: 16, connections: 1000, refs: 60, notes: 40 };

export interface CompileReport { renamedIds: number; droppedRefs: number; truncated: string[] }

const v3 = (v: { x: number; y: number; z: number } | null | undefined, fb: Vec3 = [0, 0, 0]): Vec3 =>
  v && [v.x, v.y, v.z].every(Number.isFinite) ? [v.x, v.y, v.z] : fb;
const clip = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + "…" : s);

function slug(raw: string): string {
  const s = raw.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9_.-]+/g, "-").replace(/^[^a-z0-9]+/, "").slice(0, 56);
  return s || "part";
}

export function compileGenerated(g: GeneratedScene, sceneId: string): { scene: TechnatomySceneInput; report: CompileReport } {
  const report: CompileReport = { renamedIds: 0, droppedRefs: 0, truncated: [] };
  const take = <T>(arr: T[], n: number, label: string) => {
    if (arr.length > n) report.truncated.push(`${label}: ${arr.length} → ${n}`);
    return arr.slice(0, n);
  };

  const used = new Set<string>();
  const unique = (raw: string) => {
    let base = slug(raw), cand = base, i = 2;
    while (used.has(cand)) cand = `${base}-${i++}`;
    used.add(cand);
    if (cand !== raw) report.renamedIds++;
    return cand;
  };

  const comps = take(g.components, LIMITS.components, "componentes");
  const idMap = new Map<string, string>();
  for (const c of comps) if (!idMap.has(c.id)) idMap.set(c.id, unique(c.id));
  const refIds = new Map<string, string>();
  const refs = take(g.references, LIMITS.refs, "referências").map((r) => {
    const id = unique(r.id || "ref");
    refIds.set(r.id, id);
    return { id, title: clip(r.title, 300), kind: r.kind, ...(r.url && /^https?:\/\//.test(r.url) ? { url: r.url.slice(0, 500) } : {}), ...(r.note ? { note: clip(r.note, 300) } : {}) };
  });
  const cid = (raw: string) => {
    const m = idMap.get(raw);
    if (!m) report.droppedRefs++;
    return m;
  };

  const components = comps.map((c) => {
    const geometry = c.geometry.kind === "none" ? undefined : toGeometry(c.geometry);
    // "" é a raiz; um pai que não existe também vira raiz, mas conta como referência descartada
    const parent = c.parent ? cid(c.parent) ?? null : null;
    const explode = toExplode(c.explode);
    return {
      id: idMap.get(c.id)!,
      name: clip(c.name || c.id, 120),
      parent,
      category: c.category,
      function: clip(c.function ?? "", 400),
      ...(geometry ? { geometry } : {}),
      position: v3(c.position),
      rotation: v3(c.rotation),
      material: c.material,
      ...(c.color && /^#[0-9a-fA-F]{6}$/.test(c.color) ? { color: c.color } : {}),
      ...(c.instances.length ? { instances: take(c.instances, LIMITS.instances, `instâncias de ${c.id}`).map((p) => v3(p)) } : {}),
      ...(explode ? { explode } : {}),
      specs: take(c.specs, LIMITS.specs, `specs de ${c.id}`).map((s) => {
        const referenceId = s.referenceId ? refIds.get(s.referenceId) : undefined;
        if (s.referenceId && !referenceId) report.droppedRefs++;
        return {
          key: clip(s.key, 80),
          value: typeof s.value === "string" ? clip(s.value, 200) : s.value,
          ...(s.unit ? { unit: s.unit.slice(0, 24) } : {}),
          nature: s.nature,
          ...(referenceId ? { referenceId } : {}),
        };
      }),
      confidence: Number.isFinite(c.confidence) ? Math.min(1, Math.max(0, c.confidence)) : 0.5,
      inferred: true,
    };
  });

  const connections = take(g.connections, LIMITS.connections, "conexões").flatMap((k, i) => {
    const from = cid(k.from), to = cid(k.to);
    return from && to ? [{ id: `c${i + 1}`, from, to, kind: k.kind, ...(k.label ? { label: clip(k.label, 120) } : {}) }] : [];
  });

  const animations = take(g.animations, LIMITS.animations, "animações").map((a, i) => ({
    id: slug(a.id || `anim-${i + 1}`),
    name: clip(a.name, 120),
    cycleSeconds: a.cycleSeconds > 0 && a.cycleSeconds <= 600 ? a.cycleSeconds : 4,
    description: clip(a.description, 600),
    motions: take(a.motions, LIMITS.motions, `movimentos de ${a.id}`).flatMap((m): Motion[] => {
      const component = cid(m.component);
      if (!component) return [];
      if (m.type === "glow") return [{ ...m, component, duty: Math.min(1, Math.max(0.01, m.duty)) }];
      return [{ ...m, component }];
    }),
  }));

  const sequences = g.sequences.slice(0, 8).map((s, i) => ({
    id: slug(s.id || `seq-${i + 1}`),
    name: clip(s.name, 120),
    steps: s.steps.slice(0, 40).map((st) => ({
      action: st.action,
      targets: st.targets.flatMap((t) => cid(t) ?? []).slice(0, 64),
      caption: clip(st.caption, 300),
      holdSeconds: st.holdSeconds > 0 && st.holdSeconds <= 60 ? st.holdSeconds : 3,
    })),
  })).filter((s) => s.steps.length > 0);

  const notes = (xs: string[], label: string) => take(xs, LIMITS.notes, label).map((x) => clip(x, 400));

  return {
    report,
    scene: {
      tsf: TSF_VERSION,
      id: slug(sceneId),
      title: clip(g.title || "Cena gerada", 160),
      summary: clip(g.summary, 1200),
      domain: g.domain,
      representation: g.representation,
      components,
      connections,
      animations,
      sequences,
      references: refs,
      assumptions: notes(g.assumptions, "premissas"),
      uncertainties: notes(g.uncertainties, "incertezas"),
      limitations: notes(g.limitations, "limitações"),
    },
  };
}

/** Marcadores de "automático": direção nula, distância ou ordem negativas. Tudo automático = sem bloco explode. */
function toExplode(e: GeneratedScene["components"][number]["explode"]) {
  const direction = v3(e.direction);
  const out = {
    ...(direction.some((n) => n !== 0) ? { direction } : {}),
    ...(Number.isFinite(e.distance) && e.distance >= 0 ? { distance: e.distance } : {}),
    ...(Number.isFinite(e.order) && e.order >= 0 ? { order: Math.min(100, Math.round(e.order)) } : {}),
  };
  return Object.keys(out).length ? out : undefined;
}

function toGeometry(g: Exclude<GeneratedGeometry, { kind: "none" }>) {
  switch (g.kind) {
    case "box": return { kind: "box" as const, size: v3(g.size, [10, 10, 10]), ...(g.bevel > 0 ? { bevel: g.bevel } : {}) };
    case "lathe": return { kind: "lathe" as const, axis: g.axis, profile: g.profile.slice(0, 256).map((p) => [Math.max(0, p.r), p.z] as [number, number]) };
    case "extrude": return { kind: "extrude" as const, axis: g.axis, depth: g.depth, points: g.points.slice(0, 512).map((p) => [p.u, p.v] as [number, number]) };
    case "gear": return { ...g, teeth: Math.round(g.teeth), bore: Math.max(0, g.bore) };
    case "cylinder": {
      const { segments, ...rest } = g;
      // 0 é o marcador de "liso"; abaixo do mínimo do formato não é uma escolha válida; acima, limita em vez de descartar
      return Number.isFinite(segments) && segments >= 6 ? { ...rest, segments: Math.min(128, Math.round(segments)) } : rest;
    }
    default: return g;
  }
}

/** Caminho inverso (TSF → TSF-G) para dar à IA a cena atual num refinamento incremental. A ausência volta a ser marcador. */
export function decompileScene(s: import("@/scene/schema").TechnatomyScene): GeneratedScene {
  const o = (v: Vec3) => ({ x: v[0], y: v[1], z: v[2] });
  return {
    title: s.title, summary: s.summary, domain: s.domain, representation: s.representation,
    // mesma ordem do schema de saída: o modelo lê a cena atual na ordem em que vai reescrevê-la
    references: s.references.map((r) => ({ id: r.id, title: r.title, kind: r.kind, url: r.url ?? "", note: r.note ?? "" })),
    components: s.components.map((c) => ({
      id: c.id, name: c.name, parent: c.parent ?? "", category: c.category, function: c.function,
      geometry: !c.geometry ? { kind: "none" }
        : c.geometry.kind === "box" ? { kind: "box", size: o(c.geometry.size), bevel: c.geometry.bevel ?? 0 }
        : c.geometry.kind === "lathe" ? { kind: "lathe", axis: c.geometry.axis, profile: c.geometry.profile.map(([r, z]) => ({ r, z })) }
        : c.geometry.kind === "extrude" ? { kind: "extrude", axis: c.geometry.axis, depth: c.geometry.depth, points: c.geometry.points.map(([u, v]) => ({ u, v })) }
        : c.geometry.kind === "cylinder" ? { kind: "cylinder", radius: c.geometry.radius, height: c.geometry.height, axis: c.geometry.axis, segments: c.geometry.segments ?? 0 }
        : c.geometry,
      position: o(c.position), rotation: o(c.rotation), material: c.material, color: c.color ?? "",
      instances: (c.instances ?? []).map(o),
      explode: { direction: o(c.explode?.direction ?? [0, 0, 0]), distance: c.explode?.distance ?? -1, order: c.explode?.order ?? -1 },
      specs: c.specs.map((sp) => ({ key: sp.key, value: sp.value, unit: sp.unit ?? "", nature: sp.nature, referenceId: sp.referenceId ?? "" })),
      confidence: c.confidence,
    })),
    connections: s.connections.map((k) => ({ from: k.from, to: k.to, kind: k.kind, label: k.label ?? "" })),
    animations: s.animations.map((a) => ({
      id: a.id, name: a.name, cycleSeconds: a.cycleSeconds, description: a.description,
      motions: a.motions.map((m) => (m.type === "rotate" ? { type: m.type, component: m.component, axis: m.axis, turnsPerCycle: m.turnsPerCycle, phaseDeg: m.phaseDeg } : m)),
    })),
    sequences: s.sequences.map((q) => ({ id: q.id, name: q.name, steps: q.steps })),
    assumptions: s.assumptions, uncertainties: s.uncertainties, limitations: s.limitations,
  };
}
