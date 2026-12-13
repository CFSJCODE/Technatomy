/**
 * Formato de GERAÇÃO (TSF-G): o que o Claude preenche via saída estruturada.
 *
 * Por que não pedir o TSF direto? O subconjunto de JSON Schema aceito pela API não tem tuplas,
 * regex nem limites numéricos. Então a IA preenche este formato "plano" (vetores como {x,y,z},
 * sem defaults, sem restrições) e um COMPILADOR determinístico (compile.ts) normaliza ids,
 * aplica limites, converte para TSF e só então o validador científico roda.
 * A IA produz dados; o código decide o que é aceito.
 */
import { z } from "zod";

const V3 = z.object({ x: z.number(), y: z.number(), z: z.number() });
const Axis = z.enum(["x", "y", "z"]);

const Geometry = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("box"), size: V3.describe("dimensões totais em mm"), bevel: z.number().optional() }),
  z.object({ kind: z.literal("cylinder"), radius: z.number(), height: z.number(), axis: Axis }),
  z.object({ kind: z.literal("tube"), outerRadius: z.number(), innerRadius: z.number(), height: z.number(), axis: Axis }),
  z.object({ kind: z.literal("cone"), radiusBottom: z.number(), radiusTop: z.number(), height: z.number(), axis: Axis }),
  z.object({ kind: z.literal("sphere"), radius: z.number() }),
  z.object({ kind: z.literal("torus"), radius: z.number(), tube: z.number(), axis: Axis }),
  z.object({ kind: z.literal("gear"), teeth: z.number().int(), module: z.number(), width: z.number(), bore: z.number(), axis: Axis }),
  z.object({
    kind: z.literal("lathe"),
    profile: z.array(z.object({ r: z.number(), z: z.number() })).describe("perfil (raio, altura) em mm, revolucionado no eixo; de baixo para cima"),
    axis: Axis,
  }),
  z.object({
    kind: z.literal("extrude"),
    points: z.array(z.object({ u: z.number(), v: z.number() })).describe("polígono fechado no plano perpendicular ao eixo, mm"),
    depth: z.number(),
    axis: Axis,
  }),
  z.object({ kind: z.literal("coil"), radius: z.number(), wireRadius: z.number(), turns: z.number(), length: z.number(), axis: Axis }),
]);

const Nature = z.enum(["measured", "datasheet", "standard", "typical", "estimated", "assumed", "illustrative"]);

const Component = z.object({
  id: z.string().describe("identificador curto, minúsculas e hífens, único"),
  name: z.string().describe("nome técnico no idioma do usuário"),
  parent: z.string().nullable().describe("id da montagem pai; null só para a raiz"),
  category: z.enum(["assembly", "structure", "mechanism", "electrical", "electronic", "fluid", "thermal", "fastener", "sensor", "actuator", "control", "phenomenon"]),
  function: z.string().describe("o que a peça faz no sistema, 1-2 frases"),
  geometry: Geometry.nullable().describe("null para montagens sem geometria própria"),
  position: V3.describe("posição em mm relativa ao pai"),
  rotation: V3.describe("rotação Euler XYZ em graus relativa ao pai"),
  material: z.enum(["steel", "stainless", "cast_iron", "aluminum", "copper", "brass", "titanium", "plastic", "rubber", "glass", "ceramic", "magnet", "pcb", "silicon", "solder", "carbon", "fluid", "energy", "generic"]),
  color: z.string().nullable().describe("#rrggbb opcional; null usa a cor do material"),
  instances: z.array(V3).nullable().describe("cópias repetidas (deslocamentos em mm); null se peça única"),
  explode: z.object({
    direction: V3.nullable().describe("direção de remoção no referencial do pai; null = radial automática"),
    distance: z.number().nullable(),
    order: z.number().int().nullable().describe("ordem de desmontagem: 0 sai primeiro"),
  }).nullable(),
  specs: z.array(z.object({
    key: z.string(), value: z.union([z.number(), z.string()]), unit: z.string().nullable(),
    nature: Nature.describe("de onde vem o número; 'estimated' se você não tem fonte"),
    referenceId: z.string().nullable(),
  })),
  confidence: z.number().describe("0..1, confiança na forma/posição desta peça"),
});

const Motion = z.discriminatedUnion("type", [
  z.object({ type: z.literal("rotate"), component: z.string(), axis: Axis, turnsPerCycle: z.number(), phaseDeg: z.number() }),
  z.object({ type: z.literal("slider_crank"), component: z.string(), axis: Axis, crankRadius: z.number(), rodLength: z.number(), turnsPerCycle: z.number(), phaseDeg: z.number() }),
  z.object({ type: z.literal("connecting_rod"), component: z.string(), axis: Axis, crankAxis: Axis, crankRadius: z.number(), rodLength: z.number(), turnsPerCycle: z.number(), phaseDeg: z.number() }),
  z.object({ type: z.literal("oscillate"), component: z.string(), axis: Axis, amplitude: z.number(), cyclesPerCycle: z.number(), phaseDeg: z.number() }),
  z.object({ type: z.literal("glow"), component: z.string(), cyclesPerCycle: z.number(), phaseDeg: z.number(), duty: z.number() }),
]);

export const GeneratedScene = z.object({
  title: z.string(),
  summary: z.string().describe("explicação técnica do funcionamento, 3-6 frases"),
  domain: z.enum(["mechanical", "electrical", "electronics", "embedded", "robotics", "automotive", "computing", "semiconductors", "industrial", "infrastructure", "physics", "other"]),
  representation: z.enum(["conceptual_illustration", "technical_representation", "dimensioned_model", "explanatory_animation", "physical_simulation", "validated_engineering_simulation"]),
  components: z.array(Component),
  connections: z.array(z.object({
    from: z.string(), to: z.string(),
    kind: z.enum(["fixed", "bearing", "gear_mesh", "belt", "electrical", "signal", "fluid", "thermal", "magnetic"]),
    label: z.string().nullable(),
  })),
  animations: z.array(z.object({ id: z.string(), name: z.string(), cycleSeconds: z.number(), description: z.string(), motions: z.array(Motion) })),
  sequences: z.array(z.object({
    id: z.string(), name: z.string(),
    steps: z.array(z.object({
      action: z.enum(["assemble", "explode", "isolate", "highlight", "reset", "play", "section"]),
      targets: z.array(z.string()), caption: z.string(), holdSeconds: z.number(),
    })),
  })),
  references: z.array(z.object({
    id: z.string(), title: z.string(),
    kind: z.enum(["datasheet", "standard", "manual", "paper", "textbook", "web", "user_document", "model_knowledge"]),
    url: z.string().nullable(), note: z.string().nullable(),
  })),
  assumptions: z.array(z.string()),
  uncertainties: z.array(z.string()),
  limitations: z.array(z.string()),
});
export type GeneratedScene = z.infer<typeof GeneratedScene>;
