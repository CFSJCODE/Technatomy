import * as THREE from "three";
import type { MaterialPreset } from "@/scene/schema";

/** parâmetros PBR aproximados por classe de material (aparência, não propriedades físicas) */
export const MATERIAL_PRESETS: Record<MaterialPreset, { color: string; metalness: number; roughness: number; opacity?: number }> = {
  steel: { color: "#8c96a3", metalness: 0.85, roughness: 0.42 },
  stainless: { color: "#b8c0ca", metalness: 0.9, roughness: 0.3 },
  cast_iron: { color: "#667080", metalness: 0.6, roughness: 0.7 },
  aluminum: { color: "#a9b3bf", metalness: 0.8, roughness: 0.38 },
  copper: { color: "#c47a3f", metalness: 0.9, roughness: 0.35 },
  brass: { color: "#c9a14a", metalness: 0.9, roughness: 0.35 },
  titanium: { color: "#8f949b", metalness: 0.8, roughness: 0.45 },
  plastic: { color: "#3b424d", metalness: 0, roughness: 0.6 },
  rubber: { color: "#2b3037", metalness: 0, roughness: 0.9 },
  glass: { color: "#bfe8ff", metalness: 0, roughness: 0.05, opacity: 0.3 },
  ceramic: { color: "#e6e8ea", metalness: 0, roughness: 0.4 },
  magnet: { color: "#7f8899", metalness: 0.7, roughness: 0.35 },
  pcb: { color: "#0f3d33", metalness: 0.1, roughness: 0.55 },
  silicon: { color: "#363d49", metalness: 0.3, roughness: 0.35 },
  solder: { color: "#c0c6ce", metalness: 0.9, roughness: 0.3 },
  carbon: { color: "#363b44", metalness: 0.2, roughness: 0.5 },
  fluid: { color: "#3aa3ff", metalness: 0, roughness: 0.1, opacity: 0.55 },
  energy: { color: "#ff8a3d", metalness: 0, roughness: 0.5, opacity: 0.85 },
  generic: { color: "#8a94a3", metalness: 0.3, roughness: 0.55 },
};

/**
 * O que cada material tem além de cor, metal e rugosidade: a camada que a luz real encontra (verniz, brilho de
 * tecido, anisotropia de escovado) e a textura de superfície, gerada no código (sem arquivos de imagem).
 */
type Surface = {
  texture?: TextureKind;
  /** relevo de microssuperfície (escala do bumpMap) */
  bump?: number;
  clearcoat?: number;
  clearcoatRoughness?: number;
  anisotropy?: number;
  sheen?: number;
  ior?: number;
  specularIntensity?: number;
};

type TextureKind = "brushed" | "cast" | "grain" | "speckle" | "weave" | "mask";

const SURFACE: Partial<Record<MaterialPreset, Surface>> = {
  steel: { texture: "brushed", bump: 0.35, anisotropy: 0.55 },
  stainless: { texture: "brushed", bump: 0.25, anisotropy: 0.7 },
  aluminum: { texture: "brushed", bump: 0.3, anisotropy: 0.6 },
  titanium: { texture: "brushed", bump: 0.3, anisotropy: 0.5 },
  magnet: { texture: "brushed", bump: 0.15, anisotropy: 0.4 },
  cast_iron: { texture: "cast", bump: 1.1 },
  copper: { texture: "brushed", bump: 0.2, anisotropy: 0.35 },
  brass: { texture: "brushed", bump: 0.2, anisotropy: 0.35 },
  solder: { texture: "cast", bump: 0.4 },
  plastic: { texture: "grain", bump: 0.5, clearcoat: 0.3, clearcoatRoughness: 0.35, ior: 1.46 },
  rubber: { texture: "speckle", bump: 0.9, sheen: 0.45 },
  ceramic: { texture: "grain", bump: 0.1, clearcoat: 1, clearcoatRoughness: 0.08, ior: 1.5 },
  pcb: { texture: "mask", bump: 0.25, clearcoat: 0.7, clearcoatRoughness: 0.25, ior: 1.5 },
  silicon: { clearcoat: 0.8, clearcoatRoughness: 0.12 },
  carbon: { texture: "weave", bump: 0.8, clearcoat: 1, clearcoatRoughness: 0.12, ior: 1.5 },
  glass: { clearcoat: 1, clearcoatRoughness: 0.02, ior: 1.52, specularIntensity: 1 },
  fluid: { clearcoat: 0.6, clearcoatRoughness: 0.05, ior: 1.33 },
};

/** gerador pseudoaleatório determinístico: a mesma textura em toda carga, sem Math.random */
function rng(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13; s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5; s >>>= 0;
    return s / 4294967296;
  };
}

const SIZE = 256;
/** quanto a rugosidade varia em torno do valor base, por textura (0 a 1) */
const SWING: Record<TextureKind, number> = { brushed: 0.22, cast: 0.3, grain: 0.12, speckle: 0.1, weave: 0.18, mask: 0.1 };
/** o mapa de rugosidade multiplica a rugosidade base; ele é desenhado em torno deste valor para não escurecê-la */
const ROUGH_MEAN = 0.85;
type Pair = { roughness: THREE.CanvasTexture; bump: THREE.CanvasTexture };
const cache = new Map<TextureKind, Pair>();

function canvas(): [HTMLCanvasElement, CanvasRenderingContext2D] | null {
  if (typeof document === "undefined") return null;
  const c = document.createElement("canvas");
  c.width = c.height = SIZE;
  const ctx = c.getContext("2d");
  return ctx ? [c, ctx] : null;
}

function asTexture(c: HTMLCanvasElement, repeat: number): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat, repeat);
  t.anisotropy = 8;
  t.colorSpace = THREE.NoColorSpace; // mapas de dados, não de cor
  t.needsUpdate = true;
  return t;
}

/** Desenha um par de mapas em tons de cinza: rugosidade (0,5 = valor base) e relevo. */
function draw(kind: TextureKind): Pair | null {
  const a = canvas(), b = canvas();
  if (!a || !b) return null;
  const [rc, r] = a, [bc, bm] = b;
  const rand = rng(kind.length * 7919 + kind.charCodeAt(0));
  const gray = (v: number) => `rgb(${Math.round(v)},${Math.round(v)},${Math.round(v)})`;
  const swing = SWING[kind];
  // v (0 a 255, centro 120) vale como está no relevo; na rugosidade vira um desvio em torno da média
  const col = (g: CanvasRenderingContext2D, v: number) => (g === r ? gray(Math.min(255, 255 * ROUGH_MEAN + (v - 120) * swing)) : gray(v));
  r.fillStyle = gray(255 * ROUGH_MEAN);
  r.fillRect(0, 0, SIZE, SIZE);
  bm.fillStyle = "#808080";
  bm.fillRect(0, 0, SIZE, SIZE);

  if (kind === "brushed") {
    // riscos finos na direção de U, de comprimentos e intensidades variados
    for (let i = 0; i < 1400; i++) {
      const y = rand() * SIZE, x = rand() * SIZE, len = 20 + rand() * 120, v = 90 + rand() * 80;
      for (const g of [r, bm]) {
        g.strokeStyle = col(g, v);
        g.globalAlpha = 0.18 + rand() * 0.25;
        g.lineWidth = 0.5 + rand() * 0.8;
        g.beginPath(); g.moveTo(x, y); g.lineTo(x + len, y + (rand() - 0.5) * 0.8); g.stroke();
        if (x + len > SIZE) { g.beginPath(); g.moveTo(x - SIZE, y); g.lineTo(x - SIZE + len, y); g.stroke(); }
      }
    }
  } else if (kind === "cast") {
    // grão grosso de fundição: manchas suaves e pequenas porosidades
    for (let i = 0; i < 2600; i++) {
      const x = rand() * SIZE, y = rand() * SIZE, rad = 0.6 + rand() * 3.2, v = 40 + rand() * 170;
      for (const g of [r, bm]) {
        g.fillStyle = col(g, v);
        g.globalAlpha = 0.1 + rand() * 0.25;
        g.beginPath(); g.arc(x, y, rad, 0, Math.PI * 2); g.fill();
      }
    }
  } else if (kind === "grain") {
    // textura fina de molde (injeção): ruído de alta frequência e pouca amplitude
    for (let i = 0; i < 9000; i++) {
      const x = rand() * SIZE, y = rand() * SIZE, v = 90 + rand() * 90;
      for (const g of [r, bm]) { g.fillStyle = col(g, v); g.globalAlpha = 0.35; g.fillRect(x, y, 1.2, 1.2); }
    }
  } else if (kind === "speckle") {
    // borracha: poros e microondulação
    for (let i = 0; i < 5200; i++) {
      const x = rand() * SIZE, y = rand() * SIZE, rad = 0.5 + rand() * 1.6, v = 30 + rand() * 200;
      for (const g of [r, bm]) {
        g.fillStyle = col(g, v);
        g.globalAlpha = 0.3;
        g.beginPath(); g.arc(x, y, rad, 0, Math.PI * 2); g.fill();
      }
    }
  } else if (kind === "weave") {
    // sarja de fibra de carbono: blocos 2x2 alternando a direção dos fios
    const cell = 16;
    for (let cy = 0; cy < SIZE / cell; cy++) {
      for (let cx = 0; cx < SIZE / cell; cx++) {
        const horizontal = (cx + cy) % 2 === 0;
        for (let k = 0; k < cell; k += 2) {
          const v = 120 + ((k / 2) % 2 ? 40 : -10);
          for (const g of [r, bm]) {
            g.globalAlpha = 1;
            g.fillStyle = col(g, v);
            if (horizontal) g.fillRect(cx * cell, cy * cell + k, cell, 1.6);
            else g.fillRect(cx * cell + k, cy * cell, 1.6, cell);
          }
        }
      }
    }
  } else {
    // máscara de solda: ondulação leve, quase lisa
    for (let i = 0; i < 700; i++) {
      const x = rand() * SIZE, y = rand() * SIZE, rad = 6 + rand() * 18, v = 105 + rand() * 50;
      for (const g of [r, bm]) {
        g.fillStyle = col(g, v);
        g.globalAlpha = 0.08;
        g.beginPath(); g.arc(x, y, rad, 0, Math.PI * 2); g.fill();
      }
    }
  }
  r.globalAlpha = bm.globalAlpha = 1;
  const repeat = kind === "weave" ? 1 : kind === "brushed" ? 2 : 3;
  return { roughness: asTexture(rc, repeat), bump: asTexture(bc, repeat) };
}

function maps(kind: TextureKind): Pair | null {
  const hit = cache.get(kind);
  if (hit) return hit;
  const made = draw(kind);
  if (made) cache.set(kind, made);
  return made;
}

export function makeMaterial(preset: MaterialPreset, color?: string): THREE.MeshPhysicalMaterial {
  const p = MATERIAL_PRESETS[preset];
  const s = SURFACE[preset] ?? {};
  const m = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(color ?? p.color),
    metalness: p.metalness,
    roughness: p.roughness,
    transparent: p.opacity !== undefined,
    opacity: p.opacity ?? 1,
    side: THREE.DoubleSide, // interior visível em cortes transversais
    clearcoat: s.clearcoat ?? 0,
    clearcoatRoughness: s.clearcoatRoughness ?? 0,
    sheen: s.sheen ?? 0,
    sheenRoughness: 0.6,
    sheenColor: new THREE.Color("#8d96a3"),
    ior: s.ior ?? 1.5,
    specularIntensity: s.specularIntensity ?? 1,
  });
  if (s.anisotropy) m.anisotropy = s.anisotropy;
  const t = s.texture ? maps(s.texture) : null;
  if (t) {
    m.roughnessMap = t.roughness;
    m.roughness = Math.min(1, p.roughness / ROUGH_MEAN);
    m.bumpMap = t.bump;
    m.bumpScale = s.bump ?? 0.3;
  }
  if (preset === "energy") {
    m.emissive = new THREE.Color(color ?? p.color);
    m.emissiveIntensity = 0;
  }
  return m;
}
