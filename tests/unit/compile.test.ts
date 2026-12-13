import { describe, expect, it } from "vitest";
import { compileGenerated, decompileScene } from "@/ai/compile";
import { DEMO_SCENES, bldcScene, esp32Scene } from "@/scene/demos";
import { parseSceneOrThrow, validateScene } from "@/scene/validate";

describe("compilador TSF-G → TSF", () => {
  it.each(Object.keys(DEMO_SCENES))("ida e volta preserva a demo %s", (key) => {
    const scene = parseSceneOrThrow(DEMO_SCENES[key]);
    const { scene: back, report } = compileGenerated(decompileScene(scene), scene.id);
    const v = validateScene(back);
    expect(v.issues.filter((i) => i.severity === "error")).toEqual([]);
    expect(report.renamedIds).toBe(0);
    expect(v.scene!.components.length).toBe(scene.components.length);
  });

  it("normaliza ids inválidos e reescreve referências", () => {
    const g = decompileScene(parseSceneOrThrow(bldcScene));
    const old = g.components[1]!.id;
    g.components[1]!.id = "Estator Principal";
    for (const c of g.components) if (c.parent === old) c.parent = "Estator Principal";
    const { scene, report } = compileGenerated(g, "x");
    expect(report.renamedIds).toBe(1);
    const v = validateScene(scene);
    expect(v.issues.filter((i) => i.code === "missing_parent")).toEqual([]);
    expect(v.scene!.components.some((c) => c.id === "estator-principal")).toBe(true);
  });

  it("descarta referências pendentes e valores não finitos em vez de quebrar", () => {
    const g = decompileScene(parseSceneOrThrow(esp32Scene));
    g.connections.push({ from: "fantasma", to: g.components[0]!.id, kind: "fixed", label: null });
    g.components[2]!.position = { x: Number.NaN, y: 1, z: 2 };
    const { scene, report } = compileGenerated(g, "x");
    expect(report.droppedRefs).toBeGreaterThan(0);
    expect(validateScene(scene).ok).toBe(true);
  });
});
