import { describe, expect, it } from "vitest";
import { atlasEntries, demoScenes, sceneStats } from "@/lib/catalog";

describe("Atlas", () => {
  const entries = atlasEntries();
  const byName = (name: string) => entries.filter((e) => e.name === name);

  it("agrupa instâncias numeradas numa entrada, com a contagem", () => {
    expect(byName("Bobina")).toHaveLength(1);
    expect(byName("Bobina")[0]!.count).toBe(12);
    expect(byName("Ímã")[0]!.count).toBe(14);
    expect(byName("Pistão")[0]!.count).toBe(4);
  });

  it("agrupa sufixos com letra (1A, 1B, 2A…)", () => {
    expect(byName("Braço do virabrequim")).toHaveLength(1);
    expect(byName("Braço do virabrequim")[0]!.count).toBe(8);
  });

  it("não corta designações técnicas que terminam em número", () => {
    for (const name of ["Barra de pinos J2 (19 pinos)", "Barra de pinos J3 (19 pinos)", "Cristal 40 MHz", "PCB FR-4 (2 camadas)", "Trilha de 5 V", "Regulador LDO 3,3 V (AMS1117)"])
      expect(byName(name), name).toHaveLength(1);
    expect(entries.some((e) => /\sJ$/.test(e.name))).toBe(false);
  });

  it("conta as instâncias de uma peça repetida por instanciamento", () => {
    expect(byName("Pinos J2")[0]!.count).toBe(19);
  });

  it("funde descrições que só diferem numa palavra", () => {
    expect(byName("Bobina")[0]!.function).toContain("fase A/B/C;");
  });

  it("aponta para um componente que existe na cena de origem e não lista montagens", () => {
    for (const e of entries) {
      const scene = demoScenes().find((s) => s.id === e.sceneId)!;
      const c = scene.components.find((x) => x.id === e.componentId);
      expect(c, e.key).toBeDefined();
      expect(c!.category).not.toBe("assembly");
    }
  });

  it("não repete chave e não soma contagem entre chamadas", () => {
    expect(new Set(entries.map((e) => e.key)).size).toBe(entries.length);
    expect(atlasEntries().find((e) => e.name === "Bobina")!.count).toBe(12);
  });
});

describe("estatísticas de cena", () => {
  it("conta peças físicas incluindo instâncias", () => {
    for (const s of demoScenes()) {
      const st = sceneStats(s);
      expect(st.parts).toBeGreaterThanOrEqual(s.components.filter((c) => c.geometry).length);
      expect(st.components).toBe(s.components.length);
    }
  });
});
