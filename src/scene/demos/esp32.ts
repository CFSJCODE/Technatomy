import type { TechnatomySceneInput } from "../schema";

/**
 * Placa de desenvolvimento ESP32 (formato "DevKitC", 38 pinos) com módulo WROOM-32.
 * Cena CURADA escrita à mão. Dimensões aproximadas do formato; especificações do SoC conforme datasheet Espressif.
 * Origem no centro da placa; face superior da PCB em z = 1,6 mm.
 */
const PITCH = 2.54;
const pins = Array.from({ length: 19 }, (_, i) => [(i - 9) * PITCH, 0, 0] as [number, number, number]);
const TOP = 1.6;
// ── Detalhe de aparência (ilustrativo): componentes passivos SMD, ilhas castelladas, serigrafia e fenda do conector ──
type V3 = [number, number, number];
const at = (list: [number, number][]) => list.map(([x, y]) => [x, y, 0] as V3);
const capPositions = at([[-19.4, -4.9], [-8.8, -5.2], [-17.8, 9.6], [-9.5, 8.4], [-14, 10.4], [-2.6, -3.8], [-2.6, -0.6], [-2.6, 2.6], [-2.6, 8], [-2.6, -8.6], [-23.8, 5.6], [-23.8, -5.6]]);
const resistorPositions = at([[-10.4, -9.8], [-5.2, -9.8], [-14.4, -9.8], [-19.5, 3.4], [-19.5, 0.2]]);
const castellationPositions = [-1, 1].flatMap((side) => Array.from({ length: 14 }, (_, k) => [2.4 + 1.27 * k, side * 9.2, 0] as V3));

const viaPositions = at([
  ...[-20, -16, -12, -8, -4, 0, 4, 8, 12, 16, 20, 24].flatMap((x) => [[x, 12.4], [x, -12.4]] as [number, number][]),
  [-6.4, 2.4], [-6.4, -2.4], [-11, 1.6], [-16.8, -1.6], [-1.6, 5.6], [-1.6, -6.2],
]);

export const esp32Scene: TechnatomySceneInput = {
  tsf: "0.1",
  id: "esp32-devkit",
  title: "Placa de desenvolvimento ESP32 (WROOM-32, 38 pinos)",
  summary:
    "Placa com o módulo ESP32-WROOM-32 (SoC dual-core Xtensa LX6 + flash SPI + antena PCB sob blindagem), conversor USB-UART, regulador LDO de 3,3 V, botões EN/BOOT e duas barras de pinos.",
  domain: "embedded",
  representation: "technical_representation",
  components: [
    { id: "board", name: "Placa ESP32 DevKit", parent: null, category: "assembly", function: "Plataforma de prototipagem para o SoC ESP32 com Wi-Fi e Bluetooth.", confidence: 0.85, inferred: false,
      specs: [
        { key: "Dimensões", value: "54,4 × 27,9", unit: "mm", nature: "typical" },
        { key: "Alimentação USB", value: 5, unit: "V", nature: "standard", referenceId: "ref-usb" },
      ] },
    { id: "pcb", name: "PCB FR-4 (2 camadas)", parent: "board", category: "structure", function: "Suporte mecânico e trilhas de cobre que interligam os componentes.", geometry: { kind: "box", size: [54.4, 27.9, 1.6], bevel: 0.6 }, position: [0, 0, 0.8], material: "pcb", color: "#0f3d33", confidence: 0.8, inferred: false,
      specs: [{ key: "Espessura", value: 1.6, unit: "mm", nature: "typical" }] },
    { id: "module", name: "Módulo ESP32-WROOM-32", parent: "board", category: "assembly", function: "Módulo certificado com SoC, flash, cristal e antena.", explode: { direction: [0, 0, 1], distance: 16, order: 2 } },
    { id: "module-pcb", name: "PCB do módulo", parent: "module", category: "structure", function: "Placa do módulo com ilhas castelladas soldadas na placa base.", geometry: { kind: "box", size: [25.5, 18, 0.8] }, position: [13.4, 0, TOP + 0.4], material: "pcb", color: "#163b5c", confidence: 0.8, inferred: false,
      specs: [{ key: "Dimensões do módulo", value: "18 × 25,5 × 3,1", unit: "mm", nature: "datasheet", referenceId: "ref-wroom" }] },
    { id: "shield", name: "Blindagem metálica (RF)", parent: "module", category: "structure", function: "Reduz emissões e interferências de RF sobre o SoC.", geometry: { kind: "box", size: [17.6, 16, 2.2], bevel: 0.3 }, position: [9.6, 0, TOP + 0.8 + 1.1], material: "stainless", color: "#aeb7c2", explode: { direction: [0, 0, 1], distance: 14, order: 3 }, confidence: 0.75, inferred: false },
    { id: "soc", name: "SoC ESP32-D0WD", parent: "module", category: "electronic", function: "Processador dual-core com rádio Wi-Fi 802.11 b/g/n e Bluetooth.", geometry: { kind: "box", size: [5, 5, 0.9] }, position: [8.2, 1.5, TOP + 0.8 + 0.45], material: "silicon", color: "#20252e", confidence: 0.8, inferred: false,
      specs: [
        { key: "CPU", value: "2 × Xtensa LX6", nature: "datasheet", referenceId: "ref-esp32" },
        { key: "Clock máximo", value: 240, unit: "MHz", nature: "datasheet", referenceId: "ref-esp32" },
        { key: "SRAM interna", value: 520, unit: "KB", nature: "datasheet", referenceId: "ref-esp32" },
        { key: "Encapsulamento", value: "QFN 5×5", nature: "datasheet", referenceId: "ref-esp32" },
      ] },
    { id: "flash", name: "Memória flash SPI", parent: "module", category: "electronic", function: "Armazena o firmware e o sistema de arquivos.", geometry: { kind: "box", size: [5, 6, 0.8] }, position: [12.6, -3.5, TOP + 0.8 + 0.4], material: "silicon", color: "#2a2f38", confidence: 0.7, inferred: false,
      specs: [{ key: "Capacidade", value: 4, unit: "MB", nature: "datasheet", referenceId: "ref-wroom" }] },
    { id: "crystal", name: "Cristal 40 MHz", parent: "module", category: "electronic", function: "Referência de clock do SoC e do rádio.", geometry: { kind: "box", size: [2.5, 2, 0.6] }, position: [4.2, -4, TOP + 0.8 + 0.3], material: "ceramic", color: "#c9cdd3", confidence: 0.6, inferred: false,
      specs: [{ key: "Frequência", value: 40, unit: "MHz", nature: "datasheet", referenceId: "ref-wroom" }] },
    { id: "antenna", name: "Antena PCB (meandro)", parent: "module", category: "electrical", function: "Antena impressa de 2,4 GHz; área sem cobre por baixo.", geometry: { kind: "box", size: [6.6, 16, 0.08] }, position: [22.9, 0, TOP + 0.8 + 0.05], material: "copper", color: "#c98a3c", confidence: 0.7, inferred: false },
    { id: "usb", name: "Conector micro-USB", parent: "board", category: "electrical", function: "Alimentação de 5 V e comunicação serial com o computador.", geometry: { kind: "box", size: [5.6, 7.6, 2.8], bevel: 0.4 }, position: [-25, 0, TOP + 1.4], material: "stainless", color: "#b6bec9", explode: { direction: [-1, 0, 0.4], distance: 12, order: 1 }, confidence: 0.75, inferred: false },
    { id: "uart", name: "Ponte USB-UART (CP2102)", parent: "board", category: "electronic", function: "Converte USB em UART para gravar o firmware e o monitor serial.", geometry: { kind: "box", size: [5, 5, 0.9] }, position: [-14, 5.5, TOP + 0.45], material: "silicon", color: "#1d2129", confidence: 0.7, inferred: false,
      specs: [{ key: "Encapsulamento", value: "QFN-28 5×5", nature: "typical" }] },
    { id: "ldo", name: "Regulador LDO 3,3 V (AMS1117)", parent: "board", category: "electrical", function: "Reduz 5 V do USB para 3,3 V do ESP32.", geometry: { kind: "box", size: [6.5, 3.5, 1.6] }, position: [-14, -6, TOP + 0.8], material: "plastic", color: "#22262d", confidence: 0.7, inferred: false,
      specs: [
        { key: "Saída", value: 3.3, unit: "V", nature: "datasheet", referenceId: "ref-ams1117" },
        { key: "Corrente máxima", value: 1, unit: "A", nature: "datasheet", referenceId: "ref-ams1117" },
        { key: "Dropout", value: 1.1, unit: "V", nature: "datasheet", referenceId: "ref-ams1117" },
      ] },
    { id: "ldo-tab", name: "Aba térmica do LDO", parent: "board", category: "thermal", function: "Dissipa o calor da queda de tensão (P ≈ (5 − 3,3) V × I).", geometry: { kind: "box", size: [6.5, 1.2, 0.3] }, position: [-14, -8.4, TOP + 0.15], material: "solder", color: "#c0c6ce", confidence: 0.6, inferred: true },
    { id: "btn-en", name: "Botão EN (reset)", parent: "board", category: "control", function: "Reinicia o ESP32 (pino CHIP_PU).", geometry: { kind: "box", size: [4, 3, 1.8] }, position: [-21.5, 9.5, TOP + 0.9], material: "plastic", color: "#2b3038", confidence: 0.7, inferred: false },
    { id: "btn-boot", name: "Botão BOOT (GPIO0)", parent: "board", category: "control", function: "Mantido pressionado no reset, entra no modo de gravação.", geometry: { kind: "box", size: [4, 3, 1.8] }, position: [-21.5, -9.5, TOP + 0.9], material: "plastic", color: "#2b3038", confidence: 0.7, inferred: false },
    { id: "led", name: "LED de alimentação", parent: "board", category: "electronic", function: "Indica presença de 3,3 V.", geometry: { kind: "box", size: [1.6, 0.8, 0.6] }, position: [-8, -9.8, TOP + 0.3], material: "energy", color: "#ff4b4b", confidence: 0.6, inferred: true },
    { id: "caps-smd", name: "Capacitores cerâmicos SMD", parent: "pcb", category: "electronic", function: "Desacoplam a alimentação junto ao regulador, à ponte USB-UART e ao módulo.", geometry: { kind: "box", size: [2, 1.25, 0.95], bevel: 0.12 }, position: [0, 0, 1.275], instances: capPositions, material: "ceramic", color: "#b8956a", explode: { distance: 0 }, confidence: 0.3, inferred: true },
    { id: "resistors-smd", name: "Resistores SMD", parent: "pcb", category: "electronic", function: "Limitam a corrente do LED e polarizam as linhas de reset e gravação.", geometry: { kind: "box", size: [2, 1.25, 0.55], bevel: 0.08 }, position: [0, 0, 1.075], instances: resistorPositions, material: "ceramic", color: "#17171b", explode: { distance: 0 }, confidence: 0.3, inferred: true },
    { id: "castellations", name: "Ilhas castelladas do módulo", parent: "pcb", category: "electrical", function: "Ilhas de solda que ligam o módulo à placa base.", geometry: { kind: "box", size: [0.8, 1.3, 0.05] }, position: [0, 0, 0.83], instances: castellationPositions, material: "brass", color: "#d9b44a", explode: { distance: 0 }, confidence: 0.3, inferred: true },
    { id: "silk-module", name: "Serigrafia do módulo", parent: "pcb", category: "structure", function: "Contorno impresso que indica onde o módulo é soldado.", geometry: { kind: "box", size: [27.5, 0.25, 0.03] }, position: [13.4, 0, 0.815], instances: [[0, 10.3, 0], [0, -10.3, 0]], material: "generic", color: "#e8ece9", explode: { distance: 0 }, confidence: 0.3, inferred: true },
    { id: "vias", name: "Vias da PCB", parent: "pcb", category: "electrical", function: "Furos metalizados que levam o sinal ou o plano de terra de uma face à outra.", geometry: { kind: "cylinder", radius: 0.3, height: 0.04, axis: "z" }, position: [0, 0, 0.82], instances: viaPositions, material: "copper", color: "#c98a3c", explode: { distance: 0 }, confidence: 0.3, inferred: true },
    { id: "silk-edge", name: "Serigrafia da borda do módulo", parent: "pcb", category: "structure", function: "Marca o limite esquerdo do módulo.", geometry: { kind: "box", size: [0.25, 20.6, 0.03] }, position: [-0.5, 0, 0.815], material: "generic", color: "#e8ece9", explode: { distance: 0 }, confidence: 0.3, inferred: true },
    { id: "usb-slot", name: "Abertura do conector USB", parent: "usb", category: "electrical", function: "Fenda onde entra o plugue micro-USB.", geometry: { kind: "box", size: [0.3, 6.2, 1] }, position: [-2.9, 0, 0], material: "generic", color: "#07090c", explode: { distance: 0 }, confidence: 0.35, inferred: true },
    ...[-1, 1].flatMap((s) => [
      { id: `header-${s < 0 ? "left" : "right"}`, name: `Barra de pinos ${s < 0 ? "J2" : "J3"} (19 pinos)`, parent: "board", category: "structure" as const, function: "Expõe GPIOs, alimentação e GND em passo de 2,54 mm.", geometry: { kind: "box" as const, size: [48.3, 2.5, 2.5] as [number, number, number] }, position: [0, s * 12.7, -1.25] as [number, number, number], material: "plastic" as const, color: "#15181d", explode: { direction: [0, 0, -1] as [number, number, number], distance: 14, order: 1 }, confidence: 0.75, inferred: false },
      { id: `pins-${s < 0 ? "left" : "right"}`, name: `Pinos ${s < 0 ? "J2" : "J3"}`, parent: `header-${s < 0 ? "left" : "right"}`, category: "electrical" as const, function: "Contatos dourados de 0,64 mm.", geometry: { kind: "box" as const, size: [0.64, 0.64, 11.5] as [number, number, number] }, position: [0, 0, -1.5] as [number, number, number], instances: pins, material: "brass" as const, color: "#d4a84a", confidence: 0.75, inferred: false },
    ]),
    { id: "trace-5v", name: "Trilha de 5 V", parent: "board", category: "electrical", function: "Leva os 5 V do USB ao regulador.", geometry: { kind: "box", size: [9, 0.6, 0.04] }, position: [-19, -3, TOP + 0.02], material: "copper", color: "#d08a3a", confidence: 0.4, inferred: true },
    { id: "trace-3v3", name: "Trilha de 3,3 V", parent: "board", category: "electrical", function: "Alimenta o módulo a partir do regulador.", geometry: { kind: "box", size: [14, 0.6, 0.04] }, position: [-4, -6, TOP + 0.02], material: "copper", color: "#d08a3a", confidence: 0.4, inferred: true },
    { id: "trace-uart", name: "Trilhas TX/RX", parent: "board", category: "electrical", function: "UART0 entre a ponte USB e o ESP32.", geometry: { kind: "box", size: [12, 0.4, 0.04] }, position: [-5, 5.5, TOP + 0.02], material: "copper", color: "#d08a3a", confidence: 0.4, inferred: true },
  ],
  connections: [
    { id: "k-usb-ldo", from: "usb", to: "ldo", kind: "electrical", label: "VBUS 5 V" },
    { id: "k-ldo-module", from: "ldo", to: "module", kind: "electrical", label: "3V3" },
    { id: "k-uart", from: "uart", to: "soc", kind: "signal", label: "UART0 TX/RX" },
    { id: "k-flash", from: "soc", to: "flash", kind: "signal", label: "SPI" },
  ],
  animations: [
    {
      id: "power-and-data",
      name: "Fluxo de energia e dados",
      cycleSeconds: 3,
      description: "A energia percorre USB → trilha 5 V → LDO → trilha 3,3 V → módulo; em seguida os dados seriais vão da ponte USB-UART ao SoC.",
      motions: [
        { type: "glow", component: "usb", cyclesPerCycle: 1, phaseDeg: 0, duty: 0.22 },
        { type: "glow", component: "trace-5v", cyclesPerCycle: 1, phaseDeg: -40, duty: 0.22 },
        { type: "glow", component: "ldo", cyclesPerCycle: 1, phaseDeg: -80, duty: 0.22 },
        { type: "glow", component: "trace-3v3", cyclesPerCycle: 1, phaseDeg: -120, duty: 0.22 },
        { type: "glow", component: "soc", cyclesPerCycle: 1, phaseDeg: -160, duty: 0.22 },
        { type: "glow", component: "uart", cyclesPerCycle: 1, phaseDeg: -200, duty: 0.2 },
        { type: "glow", component: "trace-uart", cyclesPerCycle: 1, phaseDeg: -240, duty: 0.2 },
        { type: "glow", component: "flash", cyclesPerCycle: 2, phaseDeg: -300, duty: 0.15 },
        { type: "glow", component: "led", cyclesPerCycle: 1, phaseDeg: 0, duty: 1 },
      ],
    },
  ],
  sequences: [
    {
      id: "tour",
      name: "Por dentro do ESP32 DevKit",
      steps: [
        { action: "assemble", caption: "Placa montada: módulo WROOM à direita, USB à esquerda.", holdSeconds: 3 },
        { action: "explode", caption: "A blindagem sobe e revela SoC, flash e cristal; as barras de pinos descem.", holdSeconds: 4 },
        { action: "isolate", targets: ["module"], caption: "Módulo WROOM-32: SoC dual-core, flash SPI de 4 MB e cristal de 40 MHz.", holdSeconds: 4 },
        { action: "play", caption: "Energia: USB 5 V → LDO → 3,3 V. Dados: USB → CP2102 → UART0.", holdSeconds: 6 },
        { action: "reset", caption: "Explore livremente.", holdSeconds: 2 },
      ],
    },
  ],
  references: [
    { id: "ref-esp32", title: "Espressif, ESP32 Series Datasheet", kind: "datasheet", url: "https://www.espressif.com/sites/default/files/documentation/esp32_datasheet_en.pdf" },
    { id: "ref-wroom", title: "Espressif, ESP32-WROOM-32 Datasheet", kind: "datasheet", url: "https://www.espressif.com/sites/default/files/documentation/esp32-wroom-32_datasheet_en.pdf" },
    { id: "ref-ams1117", title: "Advanced Monolithic Systems, AMS1117 Datasheet", kind: "datasheet" },
    { id: "ref-usb", title: "USB 2.0 Specification (VBUS nominal 5 V)", kind: "standard" },
  ],
  assumptions: ["Layout aproximado do formato DevKitC; posições de componentes passivos apenas ilustrativas.", "Ponte USB-UART CP2102 (algumas placas usam CH340)."],
  uncertainties: ["Posição exata de trilhas e componentes varia entre fabricantes de placas compatíveis."],
  limitations: ["Capacitores, resistores, vias, ilhas castelladas e serigrafia são ilustrativos (posição e valores não correspondem a um esquemático); demais passivos e diodos omitidos.", "O fluxo de energia é ilustrativo; não há simulação elétrica (SPICE)."],
};
