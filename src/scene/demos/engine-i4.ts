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


const RAD = Math.PI / 180;
type V3 = [number, number, number];
const ring = (n: number, r: number, x = 0, a0 = 0): V3[] => Array.from({ length: n }, (_, i) => [x, +(r * Math.cos((a0 + (360 / n) * i) * RAD)).toFixed(2), +(r * Math.sin((a0 + (360 / n) * i) * RAD)).toFixed(2)] as V3);

/** braço do virabrequim em perfil de "rim": contrapeso do lado oposto ao moente. Pontos (px,py) = (−z, y) do plano do braço. */
function webPoints(dir: 1 | -1): [number, number][] {
  const pts: [number, number][] = [];
  const add = (z: number, y: number) => pts.push([+(-z).toFixed(2), +y.toFixed(2)]);
  for (let a = 105; a <= 255; a += 15) add(dir * 62 * Math.cos(a * RAD), 62 * Math.sin(a * RAD));
  for (let a = -80; a <= 80; a += 20) add(dir * (R + 30 * Math.cos(a * RAD)), 30 * Math.sin(a * RAD));
  return pts;
}

/** polia de acessórios: cinco ranhuras em V na borda, rebaixo na face e cubo saliente */
const PULLEY_PROFILE: [number, number][] = (() => {
  const p: [number, number][] = [[0, -14], [60, -14]];
  for (let i = 0; i < 5; i++) {
    const h = -8 + 4 * i;
    p.push([60, h - 2], [57.2, h - 1], [57.2, h + 1], [60, h + 2]);
  }
  p.push([60, 14], [46, 14], [46, 9], [22, 9], [22, 14], [0, 14]);
  return p;
})();

/** tangente externa entre dois círculos no plano (y,z), escolhendo o lado pela pontuação */
function tangent(c1: [number, number], r1: number, c2: [number, number], r2: number, score: (p: [number, number]) => number): [[number, number], [number, number]] {
  const dy = c2[0] - c1[0], dz = c2[1] - c1[1];
  const len = Math.hypot(dy, dz);
  const uy = dy / len, uz = dz / len;
  const cosT = (r1 - r2) / len;
  const sinT = Math.sqrt(1 - cosT * cosT);
  const cands = [1, -1].map((sg) => {
    const ny = uy * cosT + -uz * sinT * sg, nz = uz * cosT + uy * sinT * sg;
    return [[c1[0] + r1 * ny, c1[1] + r1 * nz], [c2[0] + r2 * ny, c2[1] + r2 * nz]] as [[number, number], [number, number]];
  });
  return score(cands[0]![0]) >= score(cands[1]![0]) ? cands[0]! : cands[1]!;
}
const CRANK_C: [number, number] = [0, 0];
const CAM_IN_C: [number, number] = [-45, 322];
const CAM_EX_C: [number, number] = [45, 322];
const R_CRANK = 27.5; // sprocket do virabrequim (24 dentes, módulo 2) + espessura da correia
const R_CAM = 44; // sprocket dos comandos (48 dentes, módulo 1,7) + espessura da correia
const beltSeg = (id: string, name: string, [a, b]: [[number, number], [number, number]]) => {
  const dy = b[0] - a[0], dz = b[1] - a[1];
  return {
    id, name, parent: "timing-group", category: "mechanism" as const,
    function: "Trecho reto da correia dentada que sincroniza os comandos com o virabrequim (2:1).",
    geometry: { kind: "box" as const, size: [14, +Math.hypot(dy, dz).toFixed(2), 3] as V3, bevel: 0.6 },
    position: [228, +((a[0] + b[0]) / 2).toFixed(2), +((a[1] + b[1]) / 2).toFixed(2)] as V3,
    rotation: [+(Math.atan2(dz, dy) / RAD).toFixed(2), 0, 0] as V3,
    material: "rubber" as const, color: "#20252c", confidence: 0.35, inferred: true,
  };
};
const BELT = [
  beltSeg("belt-right", "Correia de sincronismo (lado direito)", tangent(CRANK_C, R_CRANK, CAM_EX_C, R_CAM, (p) => p[0])),
  beltSeg("belt-top", "Correia de sincronismo (topo)", tangent(CAM_EX_C, R_CAM, CAM_IN_C, R_CAM, (p) => p[1])),
  beltSeg("belt-left", "Correia de sincronismo (lado esquerdo)", tangent(CAM_IN_C, R_CAM, CRANK_C, R_CRANK, (p) => -p[0])),
];
const STEP48 = [-192, -144, -96, -48, 0, 48, 96, 144, 192];

const cyl = XS.flatMap((x, i) => {
  const n = i + 1;
  const pinZ = R * Math.cos((PIN_DEG[i]! * Math.PI) / 180);
  return [
    { id: `piston-${n}`, name: `Pistão ${n}`, parent: "rotating", category: "mechanism" as const,
      function: "Recebe a pressão dos gases e a transmite à biela; anéis vedam a câmara.",
      geometry: { kind: "lathe" as const, profile: [[0, -30], [BORE_R - 0.4, -30], [BORE_R - 0.4, 8], [BORE_R - 2.6, 8], [BORE_R - 2.6, 11], [BORE_R - 0.4, 11], [BORE_R - 0.4, 15], [BORE_R - 2.6, 15], [BORE_R - 2.6, 18], [BORE_R - 0.4, 18], [BORE_R - 0.4, 22], [BORE_R - 2.6, 22], [BORE_R - 2.6, 25], [BORE_R - 0.4, 25], [BORE_R - 0.4, 28], [BORE_R - 3, 30], [0, 30]] as [number, number][], axis: "z" as const },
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
      function: "Liga munhão principal ao moente e carrega o contrapeso que equilibra o conjunto.",
      geometry: { kind: "extrude" as const, points: webPoints(pinZ >= 0 ? 1 : -1), depth: 12, axis: "x" as const },
      position: [x + s * 20, 0, 0] as [number, number, number], material: "cast_iron" as const, color: "#56606e", explode: { distance: 0 },
      confidence: 0.55, inferred: true })),
    { id: `liner-${n}`, name: `Camisa do cilindro ${n}`, parent: "block-group", category: "structure" as const,
      function: "Superfície de deslizamento do pistão.",
      geometry: { kind: "tube" as const, outerRadius: 47, innerRadius: BORE_R + 0.2, height: 150, axis: "z" as const }, position: [x, 0, 165] as [number, number, number],
      material: "cast_iron" as const, color: "#5f6a7a", confidence: 0.7, inferred: false },
    { id: `chamber-${n}`, name: `Câmara de combustão ${n}`, parent: "head-group", category: "phenomenon" as const,
      function: "Mistura ar-combustível comprimida inflama após a centelha; a pressão empurra o pistão.",
      geometry: { kind: "cylinder" as const, radius: 41, height: 8, axis: "z" as const }, position: [x, 0, 234] as [number, number, number],
      material: "energy" as const, color: "#ff8a3d", confidence: 0.5, inferred: true },
    { id: `spark-${n}`, name: `Vela de ignição ${n}`, parent: "head-group", category: "electrical" as const,
      function: "Gera a centelha que inicia a combustão.",
      geometry: { kind: "lathe" as const, profile: [[0, 0], [5, 0], [5, 20], [8, 22], [8, 40], [4, 44], [4, 70], [0, 72]] as [number, number][], axis: "z" as const },
      position: [x, 0, 240] as [number, number, number], material: "ceramic" as const, color: "#e9edf2", explode: { direction: [0, 0, 1] as [number, number, number], distance: 90 }, confidence: 0.6, inferred: true },
    { id: `pin-${n}`, name: `Pino do pistão ${n}`, parent: `piston-${n}`, category: "mechanism" as const,
      function: "Articula o pistão à biela; flutua no pistão e no pé da biela.",
      geometry: { kind: "cylinder" as const, radius: 10, height: 76, axis: "x" as const }, position: [0, 0, -12] as [number, number, number],
      material: "steel" as const, color: "#b4bcc7", explode: { distance: 0 }, confidence: 0.55, inferred: true },
    { id: `bigend-${n}`, name: `Cabeça da biela ${n}`, parent: `rod-${n}`, category: "mechanism" as const,
      function: "Abraça o moente do virabrequim por meio de casquilhos.",
      geometry: { kind: "cylinder" as const, radius: 31, height: 22, axis: "x" as const }, position: [0, 0, -L / 2] as [number, number, number],
      material: "steel" as const, color: "#7d8796", explode: { distance: 0 }, confidence: 0.55, inferred: true },
    { id: `smallend-${n}`, name: `Pé da biela ${n}`, parent: `rod-${n}`, category: "mechanism" as const,
      function: "Aloja o pino do pistão.",
      geometry: { kind: "cylinder" as const, radius: 17, height: 20, axis: "x" as const }, position: [0, 0, L / 2] as [number, number, number],
      material: "steel" as const, color: "#7d8796", explode: { distance: 0 }, confidence: 0.55, inferred: true },
  ];
});

const fire = XS.map((_, i) => ({ type: "glow" as const, component: `chamber-${i + 1}`, cyclesPerCycle: 1, phaseDeg: FIRE_FRAC[i]! * 360, duty: 0.22 }));

export const engineI4Scene: TechnatomySceneInput = {
  tsf: "0.1",
  id: "engine-inline4-otto",
  title: "Motor 4 cilindros em linha (Otto, 4 tempos)",
  summary:
    "Bloco, cabeçote com dois comandos de válvulas, virabrequim de 4 moentes (1-4 e 2-3 em fase) com contrapesos, conjunto pistão-biela, correia de sincronismo, admissão e escape. Ordem de ignição 1-3-4-2: a cada 180° de virabrequim um cilindro está no tempo de expansão.",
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
    { id: "block", name: "Bloco do motor", parent: "block-group", category: "structure", function: "Estrutura fundida que aloja cilindros, galerias de água e de óleo.", geometry: { kind: "box", size: [430, 210, 215], bevel: 6 }, position: [0, 0, 132.5], material: "cast_iron", color: "#4f5a6b", confidence: 0.6, inferred: true },
    { id: "head-group", name: "Cabeçote", parent: "engine", category: "assembly", function: "Fecha os cilindros; aloja câmaras, válvulas e comandos.", explode: { direction: [0, 0, 1], distance: 300, order: 4 } },
    { id: "head", name: "Cabeçote", parent: "head-group", category: "structure", function: "Fecha os cilindros e forma as câmaras de combustão.", geometry: { kind: "box", size: [430, 200, 70], bevel: 5 }, position: [0, 0, 275], material: "aluminum", color: "#86909d", confidence: 0.6, inferred: true },
    { id: "camshaft-in", name: "Comando de admissão", parent: "head-group", category: "mechanism", function: "Abre as válvulas de admissão; gira à metade da rotação do virabrequim.", geometry: { kind: "cylinder", radius: 13, height: 420, axis: "x" }, position: [0, -45, 322], explode: { direction: [0, -0.4, 1], distance: 80 }, material: "steel", color: "#8b95a3", confidence: 0.6, inferred: true },
    { id: "camshaft-ex", name: "Comando de escape", parent: "head-group", category: "mechanism", function: "Abre as válvulas de escape.", geometry: { kind: "cylinder", radius: 13, height: 420, axis: "x" }, position: [0, 45, 322], explode: { direction: [0, 0.4, 1], distance: 80 }, material: "steel", color: "#8b95a3", confidence: 0.6, inferred: true },
    { id: "lobes-in", name: "Cames de admissão", parent: "camshaft-in", category: "mechanism", function: "Perfis excêntricos que empurram os tuchos.", geometry: { kind: "box", size: [14, 26, 40], bevel: 6 }, position: [0, 0, 7], instances: XS.flatMap((x) => [[x - 16, 0, 0], [x + 16, 0, 0]] as [number, number, number][]), material: "steel", color: "#a7b0bc", explode: { distance: 0 }, confidence: 0.5, inferred: true },
    { id: "lobes-ex", name: "Cames de escape", parent: "camshaft-ex", category: "mechanism", function: "Perfis excêntricos que empurram os tuchos.", geometry: { kind: "box", size: [14, 26, 40], bevel: 6 }, position: [0, 0, -7], instances: XS.flatMap((x) => [[x - 16, 0, 0], [x + 16, 0, 0]] as [number, number, number][]), material: "steel", color: "#a7b0bc", explode: { distance: 0 }, confidence: 0.5, inferred: true },
    ...(["in", "ex"] as const).flatMap((k) => [
      { id: `cam-nose-${k}`, name: `Ponta do comando de ${k === "in" ? "admissão" : "escape"}`, parent: `camshaft-${k}`, category: "mechanism" as const, function: "Prolonga o comando até o sprocket de sincronismo.", geometry: { kind: "cylinder" as const, radius: 11, height: 36, axis: "x" as const }, position: [220, 0, 0] as V3, material: "steel" as const, color: "#8b95a3", explode: { distance: 0 }, confidence: 0.4, inferred: true },
      { id: `cam-sprocket-${k}`, name: `Sprocket do comando de ${k === "in" ? "admissão" : "escape"}`, parent: `camshaft-${k}`, category: "mechanism" as const, function: "Recebe a correia; tem o dobro dos dentes do sprocket do virabrequim (48 × 24), por isso gira à metade da rotação.", geometry: { kind: "gear" as const, teeth: 48, module: 1.7, width: 16, bore: 0, axis: "x" as const }, position: [228, 0, 0] as V3, material: "steel" as const, color: "#98a2b0", explode: { distance: 0 }, confidence: 0.4, inferred: true },
    ]),
    { id: "cam-caps", name: "Capas de mancal dos comandos", parent: "head-group", category: "structure", function: "Seguram os munhões dos comandos no cabeçote.", geometry: { kind: "box", size: [30, 44, 24], bevel: 2.5 }, position: [0, 0, 334], instances: [-196, -96, 0, 96, 196].flatMap((x) => [[x, -45, 0], [x, 45, 0]] as V3[]), material: "aluminum", color: "#b3bcc8", explode: { direction: [0, 0, 1], distance: 40 }, confidence: 0.4, inferred: true },
    { id: "cam-cap-bolts", name: "Parafusos das capas", parent: "cam-caps", category: "fastener", function: "Prendem as capas ao cabeçote.", geometry: { kind: "cylinder", radius: 5.5, height: 8, axis: "z", segments: 6 }, position: [0, 0, 16], instances: [-196, -96, 0, 96, 196].flatMap((x) => [-45, 45].flatMap((y) => [[x, y - 14, 0], [x, y + 14, 0]] as V3[])), material: "steel", color: "#aab3bf", explode: { distance: 0 }, confidence: 0.35, inferred: true },
    { id: "head-bolts", name: "Parafusos do cabeçote", parent: "head-group", category: "fastener", function: "Prendem o cabeçote ao bloco, comprimindo a junta.", geometry: { kind: "cylinder", radius: 8, height: 10, axis: "z", segments: 6 }, position: [0, 0, 315], instances: STEP48.flatMap((x) => [[x, -91, 0], [x, 91, 0]] as V3[]), material: "steel", color: "#9aa4b2", explode: { direction: [0, 0, 1], distance: 50 }, confidence: 0.35, inferred: true },
    { id: "coil-packs", name: "Bobinas de ignição", parent: "head-group", category: "electrical", function: "Elevam a tensão para a vela de cada cilindro.", geometry: { kind: "box", size: [24, 24, 56], bevel: 4 }, position: [0, 0, 340], instances: XS.map((x) => [x, 0, 0] as V3), material: "plastic", color: "#2b3038", explode: { direction: [0, 0, 1], distance: 120 }, confidence: 0.4, inferred: true },
    { id: "timing-group", name: "Correia de sincronismo", parent: "engine", category: "assembly", function: "Liga o virabrequim aos comandos de válvulas na razão 2:1.", explode: { direction: [1, 0, 0], distance: 90, order: 5 } },
    ...BELT,
    { id: "intake-group", name: "Admissão", parent: "engine", category: "assembly", function: "Conduz o ar do corpo de borboleta até as portas do cabeçote.", explode: { direction: [0, -1, 0.2], distance: 180, order: 5 } },
    { id: "intake-plenum", name: "Plenum de admissão", parent: "intake-group", category: "fluid", function: "Câmara que equaliza a pressão antes de distribuir o ar aos cilindros.", geometry: { kind: "cylinder", radius: 36, height: 350, axis: "x" }, position: [0, -190, 285], material: "aluminum", color: "#55606d", confidence: 0.4, inferred: true },
    { id: "intake-runners", name: "Dutos de admissão", parent: "intake-group", category: "fluid", function: "Um duto por cilindro, do plenum à porta de admissão.", geometry: { kind: "cylinder", radius: 20, height: 80, axis: "y" }, position: [0, -138, 285], instances: XS.map((x) => [x, 0, 0] as V3), material: "aluminum", color: "#5d6876", confidence: 0.4, inferred: true },
    { id: "intake-flanges", name: "Flanges da admissão", parent: "intake-group", category: "structure", function: "Fixam os dutos ao cabeçote.", geometry: { kind: "box", size: [44, 12, 62], bevel: 3 }, position: [0, -104, 285], instances: XS.map((x) => [x, 0, 0] as V3), material: "aluminum", color: "#46505c", confidence: 0.35, inferred: true },
    { id: "throttle-body", name: "Corpo de borboleta", parent: "intake-group", category: "actuator", function: "Controla a vazão de ar admitido.", geometry: { kind: "cylinder", radius: 27, height: 50, axis: "x" }, position: [-200, -190, 285], material: "aluminum", color: "#7a8491", confidence: 0.4, inferred: true },
    { id: "throttle-sensor", name: "Sensor da borboleta", parent: "intake-group", category: "sensor", function: "Informa à ECU a posição da borboleta.", geometry: { kind: "box", size: [26, 22, 26], bevel: 4 }, position: [-200, -190, 328], material: "plastic", color: "#222831", confidence: 0.3, inferred: true },
    { id: "exhaust-group", name: "Escape", parent: "engine", category: "assembly", function: "Recolhe os gases queimados das quatro portas de escape.", explode: { direction: [0, 1, 0.2], distance: 180, order: 5 } },
    { id: "exhaust-pipes", name: "Tubos do coletor", parent: "exhaust-group", category: "thermal", function: "Um tubo por cilindro, da porta de escape ao coletor comum.", geometry: { kind: "cylinder", radius: 17, height: 76, axis: "y" }, position: [0, 138, 285], instances: XS.map((x) => [x, 0, 0] as V3), material: "stainless", color: "#aeb6c0", confidence: 0.4, inferred: true },
    { id: "exhaust-flanges", name: "Flanges do escape", parent: "exhaust-group", category: "structure", function: "Fixam o coletor ao cabeçote.", geometry: { kind: "box", size: [40, 10, 54], bevel: 3 }, position: [0, 104, 285], instances: XS.map((x) => [x, 0, 0] as V3), material: "cast_iron", color: "#5a6472", confidence: 0.35, inferred: true },
    { id: "exhaust-collector", name: "Coletor de escape", parent: "exhaust-group", category: "thermal", function: "Reúne os quatro tubos numa única saída.", geometry: { kind: "cylinder", radius: 27, height: 330, axis: "x" }, position: [0, 178, 285], material: "stainless", color: "#a2aab5", confidence: 0.4, inferred: true },
    { id: "exhaust-downpipe", name: "Tubo de saída", parent: "exhaust-group", category: "thermal", function: "Leva os gases ao catalisador.", geometry: { kind: "cylinder", radius: 28, height: 250, axis: "z" }, position: [-165, 178, 160], material: "stainless", color: "#a2aab5", confidence: 0.35, inferred: true },
    { id: "oil-filter", name: "Filtro de óleo", parent: "engine", category: "fluid", function: "Retém partículas do óleo antes de ele voltar aos mancais.", geometry: { kind: "cylinder", radius: 38, height: 90, axis: "y" }, position: [130, 150, 110], explode: { direction: [0, 1, -0.2], distance: 150, order: 5 }, material: "generic", color: "#2f6db5", confidence: 0.35, inferred: true },
    { id: "block-ribs", name: "Nervuras do bloco", parent: "block", category: "structure", function: "Reforçam as paredes do cilindro e dissipam calor.", geometry: { kind: "box", size: [10, 8, 150], bevel: 1.5 }, position: [0, 0, 132], instances: STEP48.flatMap((x) => [[x, -109, 0], [x, 109, 0]] as V3[]), material: "cast_iron", color: "#4a5464", explode: { distance: 0 }, confidence: 0.35, inferred: true },
    { id: "pan-ribs", name: "Nervuras do cárter", parent: "oil-pan", category: "structure", function: "Enrijecem o cárter e ajudam a resfriar o óleo.", geometry: { kind: "box", size: [8, 8, 70], bevel: 1.5 }, position: [0, 0, -32], instances: STEP48.flatMap((x) => [[x, -104, 0], [x, 104, 0]] as V3[]), material: "aluminum", color: "#444e5d", explode: { distance: 0 }, confidence: 0.35, inferred: true },
    { id: "drain-plug", name: "Bujão do cárter", parent: "oil-pan", category: "fastener", function: "Permite drenar o óleo.", geometry: { kind: "cylinder", radius: 14, height: 10, axis: "z", segments: 6 }, position: [140, 0, -90], material: "steel", color: "#aab3bf", explode: { distance: 0 }, confidence: 0.3, inferred: true },
    { id: "rotating", name: "Conjunto móvel", parent: "engine", category: "assembly", function: "Pistões, bielas e virabrequim." },
    { id: "crankshaft", name: "Virabrequim", parent: "rotating", category: "mechanism", function: "Eixo de manivelas que soma as forças dos 4 cilindros em torque.", geometry: { kind: "cylinder", radius: 28, height: 440, axis: "x" }, position: [0, 0, 0], material: "steel", color: "#8d97a5", confidence: 0.75, inferred: false,
      specs: [{ key: "Raio de manivela", value: R, unit: "mm", nature: "typical" }] },
    { id: "flywheel", name: "Volante", parent: "crankshaft", category: "mechanism", function: "Armazena energia cinética e suaviza o torque pulsante.", geometry: { kind: "lathe", profile: [[0, -13], [132, -13], [132, 13], [100, 13], [100, 6], [42, 6], [42, 13], [0, 13]], axis: "x" }, position: [-250, 0, 0], material: "steel", color: "#5d6878", explode: { distance: 0 }, confidence: 0.55, inferred: true },
    { id: "ring-gear", name: "Cremalheira de partida", parent: "flywheel", category: "mechanism", function: "Coroa dentada engrenada pelo motor de arranque na partida.", geometry: { kind: "gear", teeth: 112, module: 2.5, width: 14, bore: 131, axis: "x" }, position: [0, 0, 0], material: "steel", color: "#7a8494", explode: { distance: 0 }, confidence: 0.5, inferred: true },
    { id: "flywheel-bolts", name: "Parafusos do volante", parent: "flywheel", category: "fastener", function: "Fixam o volante ao flange do virabrequim.", geometry: { kind: "cylinder", radius: 7, height: 9, axis: "x", segments: 6 }, position: [11, 0, 0], instances: ring(8, 62, 0, 22.5), material: "steel", color: "#9aa4b2", explode: { distance: 0 }, confidence: 0.4, inferred: true },
    { id: "crank-nose", name: "Ponta do virabrequim", parent: "crankshaft", category: "mechanism", function: "Prolonga o eixo para receber o sprocket de sincronismo e a polia.", geometry: { kind: "cylinder", radius: 22, height: 100, axis: "x" }, position: [260, 0, 0], material: "steel", color: "#8d97a5", explode: { distance: 0 }, confidence: 0.45, inferred: true },
    { id: "crank-sprocket", name: "Sprocket do virabrequim", parent: "crankshaft", category: "mechanism", function: "Aciona a correia de sincronismo (24 dentes).", geometry: { kind: "gear", teeth: 24, module: 2, width: 16, bore: 0, axis: "x" }, position: [228, 0, 0], material: "steel", color: "#98a2b0", explode: { distance: 0 }, confidence: 0.4, inferred: true },
    { id: "pulley", name: "Polia do virabrequim", parent: "crankshaft", category: "mechanism", function: "Aciona a correia de acessórios (alternador, bomba d'água); ranhuras em V na borda.", geometry: { kind: "lathe", profile: PULLEY_PROFILE, axis: "x" }, position: [268, 0, 0], material: "cast_iron", color: "#5b6573", explode: { distance: 0 }, confidence: 0.45, inferred: true },
    { id: "pulley-bolts", name: "Parafusos da polia", parent: "pulley", category: "fastener", function: "Fixam a polia ao cubo do virabrequim.", geometry: { kind: "cylinder", radius: 5.5, height: 6, axis: "x", segments: 6 }, position: [11.5, 0, 0], instances: ring(6, 34, 0, 0), material: "steel", color: "#aab3bf", explode: { distance: 0 }, confidence: 0.4, inferred: true },
    { id: "crank-bolt", name: "Parafuso central", parent: "pulley", category: "fastener", function: "Prende a polia e o sprocket na ponta do virabrequim.", geometry: { kind: "cylinder", radius: 13, height: 12, axis: "x", segments: 6 }, position: [14, 0, 0], material: "steel", color: "#b4bcc7", explode: { distance: 0 }, confidence: 0.4, inferred: true },
    ...cyl,
    { id: "oil-pan", name: "Cárter", parent: "engine", category: "structure", function: "Reservatório de óleo lubrificante.", geometry: { kind: "box", size: [400, 200, 110], bevel: 8 }, position: [0, 0, -30], material: "aluminum", color: "#3b4452", explode: { direction: [0, 0, -1], distance: 170, order: 3 }, confidence: 0.5, inferred: true },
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
  assumptions: ["Geometria quadrada típica (86 × 86 mm) de motores 2,0 L; não é um modelo de fabricante.", "Bielas e pistões cinematicamente exatos (biela-manivela); massas e forças não simuladas.", "Admissão, escape, correia, polia, filtro e demais acessórios são ilustrativos: dão a aparência de um motor completo, sem dimensões de fabricante."],
  uncertainties: ["Formas de bloco, cabeçote e braços do virabrequim são simplificadas.", "A correia é desenhada em trechos retos sobre os sprockets e não gira; as relações de dentes (24 e 48) e o 2:1 estão corretas."],
  limitations: ["Válvulas, tuchos e sistemas de arrefecimento/lubrificação omitidos.", "A chama é um indicador de fase, não uma simulação de combustão."],
};
