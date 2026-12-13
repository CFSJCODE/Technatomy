import * as THREE from "three";
import type { MaterialPreset } from "@/scene/schema";

/** parâmetros PBR aproximados por classe de material (aparência, não propriedades físicas) */
export const MATERIAL_PRESETS: Record<MaterialPreset, { color: string; metalness: number; roughness: number; opacity?: number }> = {
  steel: { color: "#8c96a3", metalness: 0.85, roughness: 0.42 },
  stainless: { color: "#b8c0ca", metalness: 0.9, roughness: 0.3 },
  cast_iron: { color: "#4a525d", metalness: 0.6, roughness: 0.7 },
  aluminum: { color: "#a9b3bf", metalness: 0.8, roughness: 0.38 },
  copper: { color: "#c47a3f", metalness: 0.9, roughness: 0.35 },
  brass: { color: "#c9a14a", metalness: 0.9, roughness: 0.35 },
  titanium: { color: "#8f949b", metalness: 0.8, roughness: 0.45 },
  plastic: { color: "#2a2f37", metalness: 0, roughness: 0.6 },
  rubber: { color: "#1b1e22", metalness: 0, roughness: 0.9 },
  glass: { color: "#bfe8ff", metalness: 0, roughness: 0.05, opacity: 0.3 },
  ceramic: { color: "#e6e8ea", metalness: 0, roughness: 0.4 },
  magnet: { color: "#7f8899", metalness: 0.7, roughness: 0.35 },
  pcb: { color: "#0f3d33", metalness: 0.1, roughness: 0.55 },
  silicon: { color: "#22262e", metalness: 0.3, roughness: 0.35 },
  solder: { color: "#c0c6ce", metalness: 0.9, roughness: 0.3 },
  carbon: { color: "#24272c", metalness: 0.2, roughness: 0.5 },
  fluid: { color: "#3aa3ff", metalness: 0, roughness: 0.1, opacity: 0.55 },
  energy: { color: "#ff8a3d", metalness: 0, roughness: 0.5, opacity: 0.85 },
  generic: { color: "#8a94a3", metalness: 0.3, roughness: 0.55 },
};

export function makeMaterial(preset: MaterialPreset, color?: string): THREE.MeshStandardMaterial {
  const p = MATERIAL_PRESETS[preset];
  const m = new THREE.MeshStandardMaterial({
    color: new THREE.Color(color ?? p.color),
    metalness: p.metalness,
    roughness: p.roughness,
    transparent: p.opacity !== undefined,
    opacity: p.opacity ?? 1,
    side: THREE.DoubleSide, // interior visível em cortes transversais
  });
  if (preset === "energy") {
    m.emissive = new THREE.Color(color ?? p.color);
    m.emissiveIntensity = 0;
  }
  return m;
}
