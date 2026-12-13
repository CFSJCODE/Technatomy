/**
 * Technatomy Scene Format (TSF) — representação intermediária versionada.
 *
 * Princípios (ver docs/AI_PIPELINE.md e ADR-0003):
 *  - A IA produz DADOS (este schema), nunca HTML/JS executável.
 *  - Um motor determinístico (src/engine) transforma TSF em geometria.
 *  - Todo número carrega sua natureza epistemológica (medido, datasheet, típico, estimado…).
 *  - Unidades: comprimentos em milímetros, ângulos em graus, sistema destro, eixo Z para cima.
 *  - Um único escalar de fase (0..1) dirige todas as animações (conceito herdado do Teardown/elvarofficial:
 *    "one input drives everything").
 */
import { z } from "zod";

export const TSF_VERSION = "0.1" as const;

const id = z
  .string()
  .min(1)
  .max(64)
  .regex(/^[a-z0-9][a-z0-9_.-]*$/, "ids: minúsculas, dígitos, '_', '-', '.'");
const finite = z.number().finite();
const positive = finite.positive();
export const Vec3 = z.tuple([finite, finite, finite]);
export type Vec3 = z.infer<typeof Vec3>;
export const Axis = z.enum(["x", "y", "z"]);
export type Axis = z.infer<typeof Axis>;

/* ------------------------------------------------------------------ geometria paramétrica */
export const Geometry = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("box"), size: Vec3, bevel: finite.min(0).optional() }),
  z.object({ kind: z.literal("cylinder"), radius: positive, height: positive, axis: Axis.default("z"), segments: z.number().int().min(6).max(128).optional() }),
  z.object({ kind: z.literal("tube"), outerRadius: positive, innerRadius: positive, height: positive, axis: Axis.default("z") }),
  z.object({ kind: z.literal("cone"), radiusBottom: finite.min(0), radiusTop: finite.min(0), height: positive, axis: Axis.default("z") }),
  z.object({ kind: z.literal("sphere"), radius: positive }),
  z.object({ kind: z.literal("torus"), radius: positive, tube: positive, axis: Axis.default("z") }),
  z.object({
    kind: z.literal("gear"),
    teeth: z.number().int().min(6).max(400),
    module: positive,
    width: positive,
    bore: finite.min(0).default(0),
    axis: Axis.default("z"),
  }),
  z.object({
    kind: z.literal("lathe"),
    /** perfil [raio, altura] em mm, revolucionado ao redor do eixo */
    profile: z.array(z.tuple([finite.min(0), finite])).min(2).max(256),
    axis: Axis.default("z"),
  }),
  z.object({
    kind: z.literal("extrude"),
    /** polígono no plano perpendicular ao eixo, em mm */
    points: z.array(z.tuple([finite, finite])).min(3).max(512),
    depth: positive,
    axis: Axis.default("z"),
  }),
  z.object({
    kind: z.literal("coil"),
    radius: positive,
    wireRadius: positive,
    turns: positive.max(200),
    length: positive,
    axis: Axis.default("z"),
  }),
]);
export type Geometry = z.infer<typeof Geometry>;

export const MaterialPreset = z.enum([
  "steel", "stainless", "cast_iron", "aluminum", "copper", "brass", "titanium",
  "plastic", "rubber", "glass", "ceramic", "magnet", "pcb", "silicon", "solder",
  "carbon", "fluid", "energy", "generic",
]);
export type MaterialPreset = z.infer<typeof MaterialPreset>;

/** natureza epistemológica de cada informação (seção 14 da diretiva) */
export const Nature = z.enum(["measured", "datasheet", "standard", "typical", "estimated", "assumed", "illustrative"]);
export type Nature = z.infer<typeof Nature>;

export const Spec = z.object({
  key: z.string().min(1).max(80),
  value: z.union([finite, z.string().max(200)]),
  unit: z.string().max(24).optional(),
  nature: Nature,
  referenceId: id.optional(),
});
export type Spec = z.infer<typeof Spec>;

export const Component = z.object({
  id,
  name: z.string().min(1).max(120),
  /** id do componente pai (montagem) ou null para a raiz */
  parent: id.nullable().default(null),
  category: z.enum(["assembly", "structure", "mechanism", "electrical", "electronic", "fluid", "thermal", "fastener", "sensor", "actuator", "control", "phenomenon"]),
  function: z.string().max(400).default(""),
  /** montagens podem não ter geometria própria */
  geometry: Geometry.optional(),
  position: Vec3.default([0, 0, 0]),
  /** Euler XYZ em graus */
  rotation: Vec3.default([0, 0, 0]),
  material: MaterialPreset.default("generic"),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  /** instâncias repetidas (parafusos, ímãs, aletas): deslocamentos relativos em mm */
  instances: z.array(Vec3).max(512).optional(),
  explode: z
    .object({ direction: Vec3.optional(), distance: finite.min(0).optional(), order: z.number().int().min(0).max(100).optional() })
    .optional(),
  specs: z.array(Spec).max(40).default([]),
  confidence: finite.min(0).max(1).default(0.5),
  inferred: z.boolean().default(true),
});
export type Component = z.infer<typeof Component>;

export const Connection = z.object({
  id,
  from: id,
  to: id,
  kind: z.enum(["fixed", "bearing", "gear_mesh", "belt", "electrical", "signal", "fluid", "thermal", "magnetic"]),
  label: z.string().max(120).optional(),
});

/** Movimentos dirigidos por uma fase φ ∈ [0,1). Funções puras e determinísticas. */
export const Motion = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("rotate"),
    component: id,
    axis: Axis,
    /** voltas por ciclo de fase (pode ser negativo; engrenagens: razão de transmissão) */
    turnsPerCycle: finite,
    pivot: Vec3.optional(),
    phaseDeg: finite.default(0),
  }),
  z.object({
    /** biela-manivela exata (Teardown/elvarofficial kin.js): x(θ)=r·cosθ+√(L²−r²·sin²θ) */
    type: z.literal("slider_crank"),
    component: id,
    axis: Axis,
    crankRadius: positive,
    rodLength: positive,
    turnsPerCycle: finite.default(1),
    phaseDeg: finite.default(0),
  }),
  z.object({
    /** biela exata: pequeno olhal no pistão, grande olhal no moente. Pose de repouso = PMS. */
    type: z.literal("connecting_rod"),
    component: id,
    /** eixo do cilindro */
    axis: Axis,
    /** eixo do virabrequim (perpendicular ao do cilindro) */
    crankAxis: Axis,
    crankRadius: positive,
    rodLength: positive,
    turnsPerCycle: finite.default(1),
    phaseDeg: finite.default(0),
  }),
  z.object({
    type: z.literal("oscillate"),
    component: id,
    axis: Axis,
    amplitude: finite,
    cyclesPerCycle: finite.default(1),
    phaseDeg: finite.default(0),
  }),
  z.object({
    /** pulso de energia/emissão (corrente, combustão, fluxo) */
    type: z.literal("glow"),
    component: id,
    cyclesPerCycle: finite.default(1),
    phaseDeg: finite.default(0),
    /** largura do pulso como fração do ciclo */
    duty: finite.min(0.01).max(1).default(0.25),
  }),
]);
export type Motion = z.infer<typeof Motion>;

export const Animation = z.object({
  id,
  name: z.string().max(120),
  /** duração de um ciclo de fase em segundos na velocidade 1× */
  cycleSeconds: positive.max(600).default(4),
  motions: z.array(Motion).max(400),
  description: z.string().max(600).default(""),
});
export type Animation = z.infer<typeof Animation>;

export const SequenceStep = z.object({
  action: z.enum(["assemble", "explode", "isolate", "highlight", "reset", "play", "section"]),
  targets: z.array(id).max(64).default([]),
  caption: z.string().max(300),
  holdSeconds: positive.max(60).default(3),
});

export const Reference = z.object({
  id,
  title: z.string().max(300),
  kind: z.enum(["datasheet", "standard", "manual", "paper", "textbook", "web", "user_document", "model_knowledge"]),
  url: z.string().url().max(500).optional(),
  note: z.string().max(300).optional(),
});

export const Representation = z.enum([
  "conceptual_illustration",
  "technical_representation",
  "dimensioned_model",
  "explanatory_animation",
  "physical_simulation",
  "validated_engineering_simulation",
]);

export const Domain = z.enum([
  "mechanical", "electrical", "electronics", "embedded", "robotics", "automotive",
  "computing", "semiconductors", "industrial", "infrastructure", "physics", "other",
]);

export const TechnatomyScene = z.object({
  tsf: z.literal(TSF_VERSION),
  id,
  title: z.string().min(1).max(160),
  summary: z.string().max(1200),
  domain: Domain,
  representation: Representation,
  units: z.object({ length: z.literal("mm"), angle: z.literal("deg"), mass: z.literal("kg") }).default({ length: "mm", angle: "deg", mass: "kg" }),
  coordinateSystem: z.object({ up: z.literal("+z"), handedness: z.literal("right") }).default({ up: "+z", handedness: "right" }),
  components: z.array(Component).min(1).max(600),
  connections: z.array(Connection).max(1000).default([]),
  animations: z.array(Animation).max(16).default([]),
  sequences: z.array(z.object({ id, name: z.string().max(120), steps: z.array(SequenceStep).min(1).max(40) })).max(8).default([]),
  references: z.array(Reference).max(60).default([]),
  assumptions: z.array(z.string().max(400)).max(40).default([]),
  uncertainties: z.array(z.string().max(400)).max(40).default([]),
  limitations: z.array(z.string().max(400)).max(40).default([]),
});
export type TechnatomyScene = z.infer<typeof TechnatomyScene>;
export type TechnatomySceneInput = z.input<typeof TechnatomyScene>;
