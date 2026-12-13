import type { TechnatomySceneInput } from "../schema";

/**
 * Motor brushless outrunner classe "2212" (drones/aeromodelos), 12 ranhuras / 14 polos.
 * Cena CURADA escrita à mão (não gerada por IA). Valores típicos da classe, não de um fabricante.
 */

// ── Detalhe de aparência (ilustrativo): janelas de ventilação, braçadeira de fixação em cruz, fios e parafusos ──
type V3 = [number, number, number];
const ventWedge = (() => {
  const arc = (r: number, a0: number, a1: number, n: number) =>
    Array.from({ length: n + 1 }, (_, k) => {
      const a = ((a0 + ((a1 - a0) * k) / n) * Math.PI) / 180;
      return [Number((r * Math.cos(a)).toFixed(3)), Number((r * Math.sin(a)).toFixed(3))] as [number, number];
    });
  return [...arc(12, -17, 17, 6), ...arc(5.4, 17, -17, 4)];
})();
const vents = Array.from({ length: 6 }, (_, i) => ({
  id: `vent-${i + 1}`,
  name: `Janela de ventilação ${i + 1}`,
  parent: "bell-cap",
  category: "structure" as const,
  function: "Área escura que representa a abertura de ventilação da tampa; o ar passa pelas bobinas e as resfria.",
  geometry: { kind: "extrude" as const, axis: "z" as const, depth: 0.12, points: ventWedge },
  position: [0, 0, 0.75] as V3,   // relativo à tampa: logo acima da face superior
  rotation: [0, 0, 30 + i * 60] as V3,
  material: "generic" as const,
  color: "#0b1118",
  explode: { distance: 0 },
  confidence: 0.35,
  inferred: true,
}));
const L = 18, W = 3.2;
const crossOutline: [number, number][] = [
  [W, -L + 2], [W - 1.4, -L], [-W + 1.4, -L], [-W, -L + 2], [-W, -W],
  [-L + 2, -W], [-L, -W + 1.4], [-L, W - 1.4], [-L + 2, W], [-W, W],
  [-W, L - 2], [-W + 1.4, L], [W - 1.4, L], [W, L - 2], [W, W],
  [L - 2, W], [L, W - 1.4], [L, -W + 1.4], [L - 2, -W], [W, -W],
];

const SLOTS = 12;
const POLES = 14;
const coils = Array.from({ length: SLOTS }, (_, i) => {
  const a = (i / SLOTS) * 360;
  const r = 8.4;
  const phase = ["A", "B", "C"][i % 3]!;
  return {
    id: `coil-${i + 1}`,
    name: `Bobina ${i + 1} (fase ${phase})`,
    parent: "stator",
    category: "electrical" as const,
    function: `Enrolamento de cobre esmaltado da fase ${phase}; quando energizado magnetiza o dente do estator.`,
    geometry: { kind: "box" as const, size: [3.2, 4.6, 9.2] as [number, number, number], bevel: 0.6 },
    position: [r * Math.cos((a * Math.PI) / 180), r * Math.sin((a * Math.PI) / 180), 10] as [number, number, number],
    rotation: [0, 0, a] as [number, number, number],
    material: "copper" as const,
    color: phase === "A" ? "#c8743a" : phase === "B" ? "#b5652f" : "#d98a4c",
    confidence: 0.8,
    inferred: false,
  };
});
const magnets = Array.from({ length: POLES }, (_, i) => {
  const a = (i / POLES) * 360 + 360 / POLES / 2;
  const r = 12.45;
  return {
    id: `magnet-${i + 1}`,
    name: `Ímã ${i + 1} (${i % 2 === 0 ? "N" : "S"})`,
    parent: "rotor",
    category: "mechanism" as const,
    function: "Ímã permanente de NdFeB; polaridades alternadas formam o campo do rotor.",
    geometry: { kind: "box" as const, size: [1.5, 4.4, 8.6] as [number, number, number] },
    position: [r * Math.cos((a * Math.PI) / 180), r * Math.sin((a * Math.PI) / 180), 10] as [number, number, number],
    rotation: [0, 0, a] as [number, number, number],
    material: "magnet" as const,
    color: i % 2 === 0 ? "#8a93a6" : "#5b6375",
    confidence: 0.8,
    inferred: false,
  };
});

// comutação trapezoidal (6 passos): cada fase conduz em pulsos defasados de 120° elétricos.
// 14 polos = 7 pares → 7 ciclos elétricos por volta mecânica.
const phaseGlows = coils.map((c, i) => ({
  type: "glow" as const,
  component: c.id,
  cyclesPerCycle: 7,
  phaseDeg: -(i % 3) * 120,
  duty: 0.34,
}));

export const bldcScene: TechnatomySceneInput = {
  tsf: "0.1",
  id: "bldc-outrunner-2212",
  title: "Motor brushless outrunner (classe 2212, 12N14P)",
  summary:
    "Motor síncrono de ímãs permanentes com rotor externo. O estator fixo de 12 dentes carrega três fases em estrela; o sino (rotor) carrega 14 ímãs. O ESC comuta as fases e o campo girante arrasta o rotor.",
  domain: "electrical",
  representation: "technical_representation",
  components: [
    { id: "motor", name: "Motor BLDC outrunner", parent: null, category: "assembly", function: "Converte energia elétrica CC comutada em torque mecânico.", confidence: 0.9, inferred: false,
      specs: [
        { key: "Configuração", value: "12N14P", nature: "typical" },
        { key: "Kv", value: 1000, unit: "rpm/V", nature: "typical" },
        { key: "Diâmetro do estator", value: 22, unit: "mm", nature: "typical" },
        { key: "Altura do pacote", value: 12, unit: "mm", nature: "typical" },
        { key: "Massa", value: 0.05, unit: "kg", nature: "estimated" },
      ] },
    { id: "base", name: "Base de fixação", parent: "motor", category: "structure", function: "Fixa o motor ao braço do drone e sustenta o estator.", geometry: { kind: "cylinder", radius: 14, height: 3, axis: "z" }, position: [0, 0, 1.5], material: "aluminum", color: "#47546a", confidence: 0.8, inferred: false },
    { id: "stator", name: "Estator", parent: "motor", category: "assembly", function: "Parte fixa: núcleo laminado + enrolamentos trifásicos." },
    { id: "stator-core", name: "Núcleo do estator (lâminas de aço-silício)", parent: "stator", category: "structure", function: "Conduz o fluxo magnético; laminado para reduzir correntes parasitas.", geometry: { kind: "gear", teeth: 12, module: 1.7, width: 8, bore: 4.2, axis: "z" }, position: [0, 0, 10], material: "steel", color: "#6f7b8c", confidence: 0.75, inferred: false,
      specs: [{ key: "Espessura de lâmina", value: 0.2, unit: "mm", nature: "typical" }] },
    ...coils,
    { id: "bearing-lower", name: "Rolamento inferior", parent: "stator", category: "mechanism", function: "Guia o eixo e suporta cargas radiais.", geometry: { kind: "tube", outerRadius: 3.5, innerRadius: 1.5, height: 3, axis: "z" }, position: [0, 0, 7.5], material: "stainless", confidence: 0.7, inferred: true },
    { id: "bearing-upper", name: "Rolamento superior", parent: "stator", category: "mechanism", function: "Guia o eixo junto ao sino.", geometry: { kind: "tube", outerRadius: 3.5, innerRadius: 1.5, height: 3, axis: "z" }, position: [0, 0, 12.5], material: "stainless", confidence: 0.7, inferred: true },
    { id: "rotor", name: "Rotor (sino)", parent: "motor", category: "assembly", function: "Parte girante: sino de aço + ímãs + eixo.", explode: { direction: [0, 0, 1], distance: 30 } },
    { id: "bell", name: "Sino (carcaça do rotor)", parent: "rotor", category: "structure", function: "Fecha o circuito magnético dos ímãs e transmite torque.", geometry: { kind: "tube", outerRadius: 14, innerRadius: 13.2, height: 11, axis: "z" }, position: [0, 0, 10.5], material: "steel", color: "#546074", confidence: 0.8, inferred: false },
    { id: "bell-cap", name: "Tampa do sino", parent: "rotor", category: "structure", function: "Une o sino ao eixo; aberturas ventilam o estator.", geometry: { kind: "cylinder", radius: 14, height: 1.4, axis: "z" }, position: [0, 0, 16.7], material: "aluminum", color: "#1f8f86", confidence: 0.7, inferred: false },
    ...magnets,
    { id: "shaft", name: "Eixo", parent: "rotor", category: "mechanism", function: "Transmite o torque à hélice.", geometry: { kind: "cylinder", radius: 1.5, height: 30, axis: "z" }, position: [0, 0, 12], material: "steel", confidence: 0.8, inferred: false,
      specs: [{ key: "Diâmetro", value: 3, unit: "mm", nature: "typical" }] },
    { id: "prop-adapter", name: "Adaptador de hélice", parent: "rotor", category: "mechanism", function: "Prende a hélice ao eixo.", geometry: { kind: "lathe", profile: [[1.5, 17.4], [4, 17.4], [4, 20], [3, 21], [3, 26]], axis: "z" }, position: [0, 0, 0], material: "aluminum", color: "#9aa6b8", confidence: 0.6, inferred: true },
    ...vents,
    { id: "bell-grooves", name: "Frisos do sino", parent: "bell", category: "structure", function: "Dois frisos usinados em volta do sino (acabamento e referência de balanceamento).", geometry: { kind: "tube", outerRadius: 14.12, innerRadius: 13.9, height: 0.5, axis: "z" }, position: [0, 0, -3.1], instances: [[0, 0, 0], [0, 0, 6.2]], material: "steel", color: "#27303d", explode: { distance: 0 }, confidence: 0.35, inferred: true },
    { id: "bell-lip", name: "Aro inferior do sino", parent: "bell", category: "structure", function: "Reforça a borda aberta do sino.", geometry: { kind: "tube", outerRadius: 14.35, innerRadius: 13.2, height: 1.1, axis: "z" }, position: [0, 0, -4.95], material: "steel", color: "#465267", explode: { distance: 0 }, confidence: 0.35, inferred: true },
    { id: "shaft-clip", name: "Anel de retenção do eixo", parent: "shaft", category: "fastener", function: "Trava o eixo no sentido axial, na extremidade inferior.", geometry: { kind: "tube", outerRadius: 2.5, innerRadius: 1.4, height: 0.8, axis: "z" }, position: [0, 0, -14.2], material: "steel", color: "#7d8795", explode: { distance: 0 }, confidence: 0.35, inferred: true },
    { id: "prop-nut", name: "Porca da hélice", parent: "rotor", category: "fastener", function: "Aperta a hélice contra o adaptador.", geometry: { kind: "cylinder", radius: 3.4, height: 3, axis: "z", segments: 6 }, position: [0, 0, 27.5], material: "steel", color: "#8c97a6", confidence: 0.35, inferred: true },
    { id: "mount-cross", name: "Fixação em cruz", parent: "base", category: "structure", function: "Quatro braços com furos para prender o motor ao braço do drone.", geometry: { kind: "extrude", axis: "z", depth: 2.4, points: crossOutline }, position: [0, 0, -0.3], rotation: [0, 0, 45], material: "aluminum", color: "#364255", confidence: 0.4, inferred: true },
    { id: "mount-screws", name: "Parafusos de fixação", parent: "mount-cross", category: "fastener", function: "Parafusos M3 que prendem a cruz ao braço do drone.", geometry: { kind: "cylinder", radius: 1.55, height: 1.3, axis: "z", segments: 6 }, position: [0, 0, 1.8], instances: [[16.2, 0, 0], [-16.2, 0, 0], [0, 16.2, 0], [0, -16.2, 0]], material: "steel", color: "#a3adbb", explode: { distance: 0 }, confidence: 0.35, inferred: true },
    { id: "lead-sleeve", name: "Capa dos fios", parent: "base", category: "electrical", function: "Agrupa e protege os três fios de fase na saída do motor.", geometry: { kind: "cylinder", radius: 2.5, height: 10, axis: "y" }, position: [0, 19, 0], material: "rubber", color: "#15191f", explode: { distance: 0 }, confidence: 0.35, inferred: true },
    { id: "lead-a", name: "Fio da fase A", parent: "base", category: "electrical", function: "Leva a corrente da fase A do ESC ao enrolamento.", geometry: { kind: "cylinder", radius: 0.65, height: 36, axis: "y" }, position: [-1.4, 32, 0], material: "rubber", color: "#d9a62a", explode: { distance: 0 }, confidence: 0.3, inferred: true },
    { id: "lead-b", name: "Fio da fase B", parent: "base", category: "electrical", function: "Leva a corrente da fase B do ESC ao enrolamento.", geometry: { kind: "cylinder", radius: 0.65, height: 36, axis: "y" }, position: [0, 32, 0], material: "rubber", color: "#2f6db5", explode: { distance: 0 }, confidence: 0.3, inferred: true },
    { id: "lead-c", name: "Fio da fase C", parent: "base", category: "electrical", function: "Leva a corrente da fase C do ESC ao enrolamento.", geometry: { kind: "cylinder", radius: 0.65, height: 36, axis: "y" }, position: [1.4, 32, 0], material: "rubber", color: "#c0392b", explode: { distance: 0 }, confidence: 0.3, inferred: true },
  ],
  connections: [
    { id: "k-shaft-bearings", from: "shaft", to: "bearing-lower", kind: "bearing" },
    { id: "k-magnetic", from: "stator-core", to: "rotor", kind: "magnetic", label: "entreferro ~0,3 mm" },
  ],
  animations: [
    {
      id: "run",
      name: "Funcionamento (comutação trifásica)",
      cycleSeconds: 3,
      description: "Uma volta mecânica por ciclo. As bobinas acendem conforme a fase energizada; 7 ciclos elétricos por volta (7 pares de polos).",
      motions: [{ type: "rotate", component: "rotor", axis: "z", turnsPerCycle: 1 }, ...phaseGlows],
    },
  ],
  sequences: [
    {
      id: "tour",
      name: "Como funciona",
      steps: [
        { action: "assemble", caption: "Motor montado: o sino (rotor) gira por fora do estator.", holdSeconds: 3 },
        { action: "explode", caption: "O rotor sai pelo eixo: dentro do sino, 14 ímãs de polaridade alternada.", holdSeconds: 4 },
        { action: "isolate", targets: ["stator"], caption: "Estator: 12 dentes de aço-silício com bobinas das fases A, B e C.", holdSeconds: 4 },
        { action: "play", caption: "O ESC energiza as fases em sequência; o campo girante arrasta os ímãs.", holdSeconds: 6 },
        { action: "reset", caption: "Explore livremente.", holdSeconds: 2 },
      ],
    },
  ],
  references: [{ id: "ref-hanselman", title: "D. Hanselman, Brushless Permanent Magnet Motor Design, 2ª ed.", kind: "textbook" }],
  assumptions: ["Dimensões típicas da classe 2212; não representam um fabricante específico.", "Ligação das fases em estrela, comutação trapezoidal sensorless."],
  uncertainties: ["Entreferro, número de espiras e grau dos ímãs variam entre fabricantes."],
  limitations: ["Animação explicativa: a comutação mostrada é idealizada, sem simulação eletromagnética.", "Fios de saída, capa, fixação em cruz, janelas de ventilação (áreas escuras, sem furos reais), frisos e anel de retenção são ilustrativos; ligação interna e isolação omitidas."],
};
