/**
 * Formato de GERAÇÃO (TSF-G): o que o Claude preenche via saída estruturada.
 *
 * Por que não pedir o TSF direto? O subconjunto de JSON Schema aceito pela API não tem tuplas,
 * regex nem limites numéricos. Então a IA preenche este formato "plano" (vetores como {x,y,z},
 * sem defaults, sem restrições) e um COMPILADOR determinístico (compile.ts) normaliza ids,
 * aplica limites, converte para TSF e só então o validador científico roda.
 * A IA produz dados; o código decide o que é aceito.
 *
 * Por que NÃO há campo anulável nem opcional aqui: a API compila o schema numa gramática que restringe a
 * amostragem, e cada "T | null" (ou campo opcional) multiplica os estados dessa gramática. A documentação
 * limita a 16 os parâmetros com união de tipos e a 24 os opcionais por requisição, e ainda rejeita com 400
 * ("Schema is too complex for compilation") o que passar de limites internos não publicados. A primeira
 * versão deste arquivo tinha de 15 a 16 uniões, quase todas "valor ou null".
 * Aqui a ausência é um VALOR MARCADOR do próprio tipo ("", [], {kind:"none"}, -1), que o compilador traduz.
 * Sobram 3 uniões (geometry, motions[] e specs.value) e nenhum opcional;
 * tests/unit/generation-schema.test.ts trava esse orçamento.
 *
 * A ORDEM das propriedades é a ordem em que o modelo as escreve (a gramática segue o schema). Por isso
 * "references" vem antes de "components": as peças citam referenceId de algo que já foi escrito.
 */
import { z } from "zod";

const V3 = z.object({ x: z.number(), y: z.number(), z: z.number() });
const Axis = z.enum(["x", "y", "z"]);

const Geometry = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("none") }),
  z.object({ kind: z.literal("box"), size: V3.describe("dimensões totais em mm"), bevel: z.number().describe("raio do chanfro em mm; 0 = sem chanfro") }),
  z.object({ kind: z.literal("cylinder"), radius: z.number(), height: z.number(), axis: Axis, segments: z.number().int().describe("número de faces; 0 = cilindro liso; 6 = sextavado (parafusos e porcas)") }),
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
  parent: z.string().describe('id da montagem pai; "" somente na raiz'),
  category: z.enum(["assembly", "structure", "mechanism", "electrical", "electronic", "fluid", "thermal", "fastener", "sensor", "actuator", "control", "phenomenon"]),
  function: z.string().describe("o que a peça faz no sistema, 1-2 frases"),
  geometry: Geometry.describe('forma da peça; {"kind":"none"} para montagens sem geometria própria'),
  position: V3.describe("posição em mm relativa ao pai"),
  rotation: V3.describe("rotação Euler XYZ em graus relativa ao pai"),
  material: z.enum(["steel", "stainless", "cast_iron", "aluminum", "copper", "brass", "titanium", "plastic", "rubber", "glass", "ceramic", "magnet", "pcb", "silicon", "solder", "carbon", "fluid", "energy", "generic"]),
  color: z.string().describe('#rrggbb; "" usa a cor do material'),
  instances: z.array(V3).describe("cópias repetidas (deslocamentos em mm); [] se a peça é única"),
  explode: z.object({
    direction: V3.describe("direção de remoção no referencial do pai; 0,0,0 = radial automática"),
    distance: z.number().describe("afastamento em mm na vista explodida; -1 = automático; 0 = a peça não se separa"),
    order: z.number().int().describe("ordem de desmontagem: 0 sai primeiro; -1 = automática"),
  }),
  specs: z.array(z.object({
    key: z.string(), value: z.union([z.number(), z.string()]),
    unit: z.string().describe('unidade (mm, V, N·m…); "" se não houver'),
    nature: Nature.describe("de onde vem o número; 'estimated' se você não tem fonte"),
    referenceId: z.string().describe('id de uma referência já listada; "" se não houver'),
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
  references: z.array(z.object({
    id: z.string(), title: z.string(),
    kind: z.enum(["datasheet", "standard", "manual", "paper", "textbook", "web", "user_document", "model_knowledge"]),
    url: z.string().describe('"" se não houver URL verificável'),
    note: z.string().describe('"" se não houver'),
  })),
  components: z.array(Component),
  connections: z.array(z.object({
    from: z.string(), to: z.string(),
    kind: z.enum(["fixed", "bearing", "gear_mesh", "belt", "electrical", "signal", "fluid", "thermal", "magnetic"]),
    label: z.string().describe('"" se não houver'),
  })),
  animations: z.array(z.object({ id: z.string(), name: z.string(), cycleSeconds: z.number(), description: z.string(), motions: z.array(Motion) })),
  sequences: z.array(z.object({
    id: z.string(), name: z.string(),
    steps: z.array(z.object({
      action: z.enum(["assemble", "explode", "isolate", "highlight", "reset", "play", "section"]),
      targets: z.array(z.string()), caption: z.string(), holdSeconds: z.number(),
    })),
  })),
  assumptions: z.array(z.string()),
  uncertainties: z.array(z.string()),
  limitations: z.array(z.string()),
});
export type GeneratedScene = z.infer<typeof GeneratedScene>;
export type GeneratedGeometry = GeneratedScene["components"][number]["geometry"];

/**
 * Contrato textual do formato, anexado ao prompt de sistema pelo pipeline. Fica aqui, junto do schema, porque
 * muda com ele; o prompt versionado no banco cuida de método e comportamento, não de sintaxe de saída.
 */
export const OUTPUT_CONVENTIONS = `FORMATO DE SAÍDA (vale sobre qualquer menção a "null" nas instruções acima)
O schema não tem campos nulos nem opcionais: todo campo é preenchido. Quando um valor não se aplica, use o marcador:
- parent "" somente na raiz; geometry {"kind":"none"} em montagens sem geometria própria.
- color "" para usar a cor do material; instances [] em peça única; box.bevel 0 sem chanfro; cylinder.segments 0 para cilindro liso.
- explode.direction 0,0,0 para direção automática (radial); explode.distance -1 para afastamento automático
  (0 significa que a peça não se separa); explode.order -1 para ordem automática.
- unit, referenceId, label, url e note: "" quando não houver.
"references" é escrito antes das peças: cite em specs somente ids que constem dessa lista.`;

/**
 * Chaves cujo valor é sempre um enum do schema. A API avisa que a saída estruturada não garante a caixa
 * (maiúsculas/minúsculas) de valores de enum; como todos os nossos são minúsculos, normalizamos antes de validar.
 * tests/unit/generation-schema.test.ts verifica que esta lista bate com o schema.
 */
export const ENUM_KEYS: ReadonlySet<string> = new Set(["domain", "representation", "category", "material", "kind", "nature", "axis", "crankAxis", "action", "type"]);

function lowerEnums(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(lowerEnums);
  if (v && typeof v === "object") {
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, typeof x === "string" && ENUM_KEYS.has(k) ? x.toLowerCase() : lowerEnums(x)]));
  }
  return v;
}

export type ParsedScene = { ok: true; scene: GeneratedScene } | { ok: false; error: string };

/**
 * Texto devolvido pelo modelo → TSF-G validado. Nunca lança: quem chama precisa registrar o consumo da
 * chamada mesmo quando a resposta não serve (resposta cortada, recusa em texto livre, valor fora do enum).
 */
export function parseGeneratedScene(text: string): ParsedScene {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, error: "a resposta não é um JSON completo" };
  }
  const r = GeneratedScene.safeParse(lowerEnums(raw));
  if (r.success) return { ok: true, scene: r.data };
  const issues = r.error.issues.slice(0, 3).map((i) => `${i.path.join(".") || "(raiz)"}: ${i.message}`);
  return { ok: false, error: `${r.error.issues.length} campo(s) fora do schema — ${issues.join("; ")}`.slice(0, 400) };
}
