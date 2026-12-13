import type { TechnatomySceneInput } from "../schema";

/**
 * Motor de combustão interna 4 cilindros em linha, 4 tempos, ciclo Otto. Cena CURADA escrita à mão.
 * Geometria "quadrada" típica de um 2,0 L (diâmetro = curso = 86 mm). Biela 143 mm. Ordem de ignição 1-3-4-2.
 * A fase φ ∈ [0,1) cobre um ciclo completo de 720° do virabrequim.
 */
const R = 43; // raio da manivela = curso/2
const L = 143; // comprimento da biela (centro a centro)
const BORE_R = 43;
const XS = [-144, -48, 48, 144];
const PIN_DEG = [0, 180, 180, 0]; // moentes 1 e 4 em fase, 2 e 3 a 180°
const FIRE_FRAC = [0, 0.75, 0.25, 0.5]; // cilindro i dispara em (ângulo/720): 1→0°, 2→540°, 3→180°, 4→360°
const PIN_Z_TDC = R + L; // 186 mm

const cyl = XS.flatMap((x, i) => {
  const n = i + 1;
  const pinZ = R * Math.cos((PIN_DEG[i]! * Math.PI) / 180);
  return [
    { id: `piston-${n}`, name: `Pistão ${n}`, parent: "rotating", category: "mechanism" as const,
      function: "Recebe a pressão dos gases e a transmite à biela; anéis vedam a câmara.",
      geometry: { kind: "lathe" as const, profile: [[0, -30], [BORE_R - 0.4, -30], [BORE_R - 0.4, 28], [BORE_R - 3, 30], [0, 30]] as [number, number][], axis: "z" as const },
      position: [x, 0, PIN_Z_TDC + 12] as [number, number, number], material: "aluminum" as const, color: "#b9c3cf",
      explode: { direction: [0, 0, 1] as [number, number, number], distance: 170, order: 2 }, confidence: 0.7, inferred: false,
      specs: [{ key: "Diâmetro", value: 86, unit: "mm", nature: "typical" as const }] },
    { id: `rod-${n}`, name: `Biela ${n}`, parent: "rotating", category: "mechanism" as const,
      function: "Converte o movimento alternativo do pistão em rotação do virabrequim.",
      geometry: { kind: "box" as const, size: [16, 22, L + 26] as [number, number, number], bevel: 2 },
      position: [x, 0, R + L / 2] as [number, number, number], material: "steel" as const, color: "#7d8796",
      explode: { direction: [0, 0, 1] as [number, number, number], distance: 110, order: 1 }, confidence: 0.65, inferred: false,
      specs: [{ key: "Comprimento", value: L, unit: "mm", nature: "typical" as const }, { key: "Razão λ = r/L", value: +(R / L).toFixed(3), nature: "typical" as const }] },
    { id: `crankpin-${n}`, name: `Moente ${n}`, parent: "crankshaft", category: "mechanism" as const,
      function: "Munhão excêntrico onde a biela se articula.",
      geometry: { kind: "cylinder" as const, radius: 24, height: 26, axis: "x" as const }, position: [x, 0, pinZ] as [number, number, number],
      material: "steel" as const, color: "#9aa4b2", explode: { distance: 0 }, confidence: 0.7, inferred: false },
    ...[-1, 1].map((s) => ({
      id: `web-${n}-${s < 0 ? "a" : "b"}`, name: `Braço do virabrequim ${n}${s < 0 ? "A" : "B"}`, parent: "crankshaft", category: "mechanism" as const,
      function: "Liga munhão principal ao moente e carrega o contrapeso.",
      geometry: { kind: "box" as const, size: [12, 64, R + 70] as [number, number, number], bevel: 3 },
      position: [x + s * 20, 0, pinZ / 2 - Math.sign(pinZ) * 14] as [number, number, number], material: "cast_iron" as const, color: "#56606e", explode: { distance: 0 },
      confidence: 0.6, inferred: true })),
    { id: `liner-${n}`, name: `Camisa do cilindro ${n}`, parent: "block-group", category: "structure" as const,
      function: "Superfície de deslizamento do pistão.",
      geometry: { kind: "tube" as const, outerRadius: 47, innerRadius: BORE_R + 0.2, height: 150, axis: "z" as const }, position: [x, 0, 165] as [number, number, number],
      material: "cast_iron" as const, color: "#4b5563", confidence: 0.7, inferred: false },
    { id: `chamber-${n}`, name: `Câmara de combustão ${n}`, parent: "head-group", category: "phenomenon" as const,
      function: "Mistura ar-combustível comprimida inflama após a centelha; a pressão empurra o pistão.",
      geometry: { kind: "cylinder" as const, radius: 41, height: 8, axis: "z" as const }, position: [x, 0, 234] as [number, number, number],
      material: "energy" as const, color: "#ff8a3d", confidence: 0.5, inferred: true },
    { id: `spark-${n}`, name: `Vela de ignição ${n}`, parent: "head-group", category: "electrical" as const,
      function: "Gera a centelha que inicia a combustão.",
      geometry: { kind: "lathe" as const, profile: [[0, 0], [5, 0], [5, 20], [8, 22], [8, 40], [4, 44], [4, 70], [0, 72]] as [number, number][], axis: "z" as const },
      position: [x, 0, 240] as [number, number, number], material: "ceramic" as const, color: "#e9edf2", explode: { direction: [0, 0, 1] as [number, number, number], distance: 90 }, confidence: 0.6, inferred: true },
  ];
});

const fire = XS.map((_, i) => ({ type: "glow" as const, component: `chamber-${i + 1}`, cyclesPerCycle: 1, phaseDeg: FIRE_FRAC[i]! * 360, duty: 0.22 }));

export const engineI4Scene: TechnatomySceneInput = {
  tsf: "0.1",
  id: "engine-inline4-otto",
  title: "Motor 4 cilindros em linha (Otto, 4 tempos)",
  summary:
    "Bloco, cabeçote com dois comandos de válvulas, virabrequim de 4 moentes (1-4 e 2-3 em fase) e conjunto pistão-biela. Ordem de ignição 1-3-4-2: a cada 180° de virabrequim um cilindro está no tempo de expansão.",
  domain: "automotive",
  representation: "explanatory_animation",
  components: [
    { id: "engine", name: "Motor I4 2,0 L", parent: null, category: "assembly", function: "Converte a energia química do combustível em trabalho no eixo.", confidence: 0.85, inferred: false,
      specs: [
        { key: "Cilindrada", value: 1998, unit: "cm³", nature: "typical" },
        { key: "Diâmetro × curso", value: "86 × 86", unit: "mm", nature: "typical" },
        { key: "Taxa de compressão", value: 10.5, nature: "typical" },
        { key: "Ordem de ignição", value: "1-3-4-2", nature: "standard" },
      ] },
    { id: "block-group", name: "Bloco", parent: "engine", category: "assembly", function: "Estrutura que aloja cilindros e mancais.", explode: { direction: [0, 0, 1], distance: 150, order: 3 } },
    { id: "block", name: "Bloco do motor", parent: "block-group", category: "structure", function: "Estrutura fundida que aloja cilindros, galerias de água e de óleo.", geometry: { kind: "box", size: [430, 210, 215], bevel: 6 }, position: [0, 0, 132.5], material: "cast_iron", color: "#2d3643", confidence: 0.6, inferred: true },
    { id: "head-group", name: "Cabeçote", parent: "engine", category: "assembly", function: "Fecha os cilindros; aloja câmaras, válvulas e comandos.", explode: { direction: [0, 0, 1], distance: 300, order: 4 } },
    { id: "head", name: "Cabeçote", parent: "head-group", category: "structure", function: "Fecha os cilindros e forma as câmaras de combustão.", geometry: { kind: "box", size: [430, 200, 70], bevel: 5 }, position: [0, 0, 275], material: "aluminum", color: "#5f6b7a", confidence: 0.6, inferred: true },
    { id: "camshaft-in", name: "Comando de admissão", parent: "head-group", category: "mechanism", function: "Abre as válvulas de admissão; gira à metade da rotação do virabrequim.", geometry: { kind: "cylinder", radius: 13, height: 420, axis: "x" }, position: [0, -45, 322], explode: { direction: [0, -0.4, 1], distance: 80 }, material: "steel", color: "#8b95a3", confidence: 0.6, inferred: true },
    { id: "camshaft-ex", name: "Comando de escape", parent: "head-group", category: "mechanism", function: "Abre as válvulas de escape.", geometry: { kind: "cylinder", radius: 13, height: 420, axis: "x" }, position: [0, 45, 322], explode: { direction: [0, 0.4, 1], distance: 80 }, material: "steel", color: "#8b95a3", confidence: 0.6, inferred: true },
    { id: "lobes-in", name: "Cames de admissão", parent: "camshaft-in", category: "mechanism", function: "Perfis excêntricos que empurram os tuchos.", geometry: { kind: "box", size: [14, 26, 40], bevel: 6 }, position: [0, 0, 7], instances: XS.flatMap((x) => [[x - 16, 0, 0], [x + 16, 0, 0]] as [number, number, number][]), material: "steel", color: "#a7b0bc", explode: { distance: 0 }, confidence: 0.5, inferred: true },
    { id: "lobes-ex", name: "Cames de escape", parent: "camshaft-ex", category: "mechanism", function: "Perfis excêntricos que empurram os tuchos.", geometry: { kind: "box", size: [14, 26, 40], bevel: 6 }, position: [0, 0, -7], instances: XS.flatMap((x) => [[x - 16, 0, 0], [x + 16, 0, 0]] as [number, number, number][]), material: "steel", color: "#a7b0bc", explode: { distance: 0 }, confidence: 0.5, inferred: true },
    { id: "rotating", name: "Conjunto móvel", parent: "engine", category: "assembly", function: "Pistões, bielas e virabrequim." },
    { id: "crankshaft", name: "Virabrequim", parent: "rotating", category: "mechanism", function: "Eixo de manivelas que soma as forças dos 4 cilindros em torque.", geometry: { kind: "cylinder", radius: 28, height: 440, axis: "x" }, position: [0, 0, 0], material: "steel", color: "#8d97a5", confidence: 0.75, inferred: false,
      specs: [{ key: "Raio de manivela", value: R, unit: "mm", nature: "typical" }] },
    { id: "flywheel", name: "Volante", parent: "crankshaft", category: "mechanism", function: "Armazena energia cinética e suaviza o torque pulsante.", geometry: { kind: "cylinder", radius: 140, height: 26, axis: "x" }, position: [-250, 0, 0], material: "steel", color: "#3f4957", explode: { distance: 0 }, confidence: 0.6, inferred: true },
    { id: "pulley", name: "Polia do virabrequim", parent: "crankshaft", category: "mechanism", function: "Aciona correia de acessórios e sincronismo.", geometry: { kind: "cylinder", radius: 60, height: 24, axis: "x" }, position: [240, 0, 0], material: "cast_iron", color: "#56606e", explode: { distance: 0 }, confidence: 0.5, inferred: true },
    ...cyl,
    { id: "oil-pan", name: "Cárter", parent: "engine", category: "structure", function: "Reservatório de óleo lubrificante.", geometry: { kind: "box", size: [400, 200, 110], bevel: 8 }, position: [0, 0, -30], material: "aluminum", color: "#26303c", explode: { direction: [0, 0, -1], distance: 170, order: 3 }, confidence: 0.5, inferred: true },
  ],
  animations: [
    {
      id: "otto-cycle",
      name: "Ciclo de 4 tempos (720°)",
      cycleSeconds: 4,
      description: "Uma fase completa = 2 voltas do virabrequim. A câmara acende no início do tempo de expansão de cada cilindro, na ordem 1-3-4-2.",
      motions: [
        { type: "rotate", component: "crankshaft", axis: "x", turnsPerCycle: -2 },
        ...XS.map((_, i) => ({ type: "slider_crank" as const, component: `piston-${i + 1}`, axis: "z" as const, crankRadius: R, rodLength: L, turnsPerCycle: 2, phaseDeg: PIN_DEG[i]! })),
        ...XS.map((_, i) => ({ type: "connecting_rod" as const, component: `rod-${i + 1}`, axis: "z" as const, crankAxis: "x" as const, crankRadius: R, rodLength: L, turnsPerCycle: 2, phaseDeg: PIN_DEG[i]! })),
        { type: "rotate", component: "camshaft-in", axis: "x", turnsPerCycle: -1 },
        { type: "rotate", component: "camshaft-ex", axis: "x", turnsPerCycle: -1 },
        ...fire,
      ],
    },
  ],
  sequences: [
    {
      id: "tour",
      name: "Os quatro tempos",
      steps: [
        { action: "assemble", caption: "Motor montado: bloco, cabeçote e cárter escondem o conjunto móvel.", holdSeconds: 3 },
        { action: "explode", caption: "Cabeçote e bloco sobem; o cárter desce. O conjunto móvel fica exposto.", holdSeconds: 4 },
        { action: "isolate", targets: ["rotating"], caption: "Virabrequim, bielas e pistões: moentes 1-4 e 2-3 a 180°.", holdSeconds: 4 },
        { action: "play", caption: "Admissão, compressão, expansão e escape; ignição na ordem 1-3-4-2.", holdSeconds: 8 },
        { action: "reset", caption: "Explore livremente.", holdSeconds: 2 },
      ],
    },
  ],
  references: [
    { id: "ref-heywood", title: "J. B. Heywood, Internal Combustion Engine Fundamentals, 2ª ed. (2018)", kind: "textbook" },
  ],
  assumptions: ["Geometria quadrada típica (86 × 86 mm) de motores 2,0 L; não é um modelo de fabricante.", "Bielas e pistões cinematicamente exatos (biela-manivela); massas e forças não simuladas."],
  uncertainties: ["Formas de bloco, cabeçote e braços do virabrequim são simplificadas."],
  limitations: ["Válvulas, tuchos, corrente de sincronismo e sistemas de arrefecimento/lubrificação omitidos.", "A chama é um indicador de fase, não uma simulação de combustão."],
};
