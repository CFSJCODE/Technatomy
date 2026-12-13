/** Catálogo de apresentação: rótulos em PT-BR e helpers sobre as cenas curadas. Dados puros (cliente e servidor). */
import { DEMO_SCENES } from "@/scene/demos";
import { parseSceneOrThrow } from "@/scene/validate";
import type { TechnatomyScene, Component, Nature } from "@/scene/schema";

export const DOMAIN_LABEL: Record<TechnatomyScene["domain"], string> = {
  mechanical: "Mecânica", electrical: "Elétrica", electronics: "Eletrônica", embedded: "Sistemas embarcados",
  robotics: "Robótica", automotive: "Automotiva", computing: "Computação", semiconductors: "Semicondutores",
  industrial: "Industrial", infrastructure: "Infraestrutura", physics: "Física", other: "Outros",
};

export const CATEGORY_LABEL: Record<Component["category"], string> = {
  assembly: "Montagem", structure: "Estrutura", mechanism: "Mecanismo", electrical: "Elétrico", electronic: "Eletrônico",
  fluid: "Fluido", thermal: "Térmico", fastener: "Fixação", sensor: "Sensor", actuator: "Atuador", control: "Controle",
  phenomenon: "Fenômeno",
};

/** Natureza epistemológica: rótulo + abreviação (nunca só cor). */
export const NATURE_LABEL: Record<Nature, { label: string; short: string; hint: string }> = {
  measured: { label: "Medido", short: "MED", hint: "Valor medido em um exemplar real." },
  datasheet: { label: "Datasheet", short: "DS", hint: "Valor de folha de dados do fabricante." },
  standard: { label: "Norma", short: "NOR", hint: "Valor definido por norma técnica." },
  typical: { label: "Típico", short: "TÍP", hint: "Valor típico da classe de produto, não de um modelo específico." },
  estimated: { label: "Estimado", short: "EST", hint: "Estimativa de engenharia." },
  assumed: { label: "Suposto", short: "SUP", hint: "Hipótese adotada para a representação." },
  illustrative: { label: "Ilustrativo", short: "ILU", hint: "Apenas para ilustrar; não usar como dado." },
};

export const REPRESENTATION_LABEL: Record<TechnatomyScene["representation"], string> = {
  conceptual_illustration: "Ilustração conceitual",
  technical_representation: "Representação técnica",
  dimensioned_model: "Modelo dimensionado",
  explanatory_animation: "Animação explicativa",
  physical_simulation: "Simulação física",
  validated_engineering_simulation: "Simulação validada",
};

let parsed: TechnatomyScene[] | null = null;
export function demoScenes(): TechnatomyScene[] {
  parsed ??= Object.values(DEMO_SCENES).map((s) => parseSceneOrThrow(s));
  return parsed;
}
export function demoScene(id: string): TechnatomyScene | null {
  return demoScenes().find((s) => s.id === id) ?? null;
}

export function sceneStats(s: TechnatomyScene) {
  const parts = s.components.filter((c) => c.geometry).reduce((n, c) => n + (c.instances?.length || 1), 0);
  const specs = s.components.reduce((n, c) => n + c.specs.length, 0);
  return { components: s.components.length, parts, specs, animations: s.animations.length, references: s.references.length };
}

export interface AtlasEntry {
  key: string;
  name: string;
  category: Component["category"];
  function: string;
  sceneId: string;
  sceneTitle: string;
  componentId: string;
  specs: Component["specs"];
  /** Quantas peças iguais da mesma máquina esta entrada representa (ex.: 12 bobinas). */
  count: number;
}

/**
 * Sufixo de instância: um número isolado no fim do nome, com letra opcional e observação entre parênteses
 * ("Bobina 3 (fase C)", "Braço do virabrequim 2B", "Pistão 4"). Exige espaço antes do número, para não cortar
 * designações técnicas como "J2", "FR-4" ou "ESP32".
 */
const INSTANCE_SUFFIX = /\s+\d+[A-Za-z]?(\s*\([^)]*\))?$/;

const TOKENS = /[\p{L}\p{N}]+|[^\p{L}\p{N}]+/gu;

/**
 * Funde as descrições quase iguais de peças agrupadas, palavra a palavra: "…da fase A; …", "…da fase B; …" e
 * "…da fase C; …" viram "…da fase A/B/C; …". Se as frases têm estruturas diferentes, vale a primeira.
 */
function mergeTexts(texts: string[]): string {
  const distinct = [...new Set(texts)];
  if (distinct.length < 2) return distinct[0] ?? "";
  const rows = distinct.map((t) => t.match(TOKENS) ?? []);
  if (rows.some((r) => r.length !== rows[0]!.length)) return distinct[0]!;
  return rows[0]!.map((_, i) => [...new Set(rows.map((r) => r[i]!))].join("/")).join("");
}

/** Atlas: peças curadas, agrupando instâncias numeradas ("Bobina 1..12") numa entrada só, com a contagem. */
export function atlasEntries(): AtlasEntry[] {
  const out = new Map<string, AtlasEntry>();
  const functions = new Map<string, string[]>();
  for (const s of demoScenes()) {
    for (const c of s.components) {
      if (c.category === "assembly") continue;
      const base = c.name.replace(INSTANCE_SUFFIX, "").trim() || c.name;
      const key = `${s.id}:${base.toLowerCase()}`;
      const n = c.instances?.length || 1;
      const hit = out.get(key);
      if (hit) { hit.count += n; functions.get(key)!.push(c.function); }
      else {
        out.set(key, { key, name: base, category: c.category, function: c.function, sceneId: s.id, sceneTitle: s.title, componentId: c.id, specs: c.specs, count: n });
        functions.set(key, [c.function]);
      }
    }
  }
  for (const [key, e] of out) e.function = mergeTexts(functions.get(key)!);
  return [...out.values()].sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
}
