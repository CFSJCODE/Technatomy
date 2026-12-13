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

  it.each(Object.keys(DEMO_SCENES))("ida e volta não perde nenhum campo das peças, conexões e referências da demo %s", (key) => {
    const scene = parseSceneOrThrow(DEMO_SCENES[key]);
    const back = validateScene(compileGenerated(decompileScene(scene), scene.id).scene).scene!;
    // o compilador marca tudo como gerado por IA e renumera as conexões; o resto tem de voltar idêntico
    const part = ({ inferred: _inferred, ...c }: (typeof scene.components)[number]) => c;
    const link = ({ id: _id, ...k }: (typeof scene.connections)[number]) => k;
    expect(back.components.map(part)).toEqual(scene.components.map(part));
    expect(back.connections.map(link)).toEqual(scene.connections.map(link));
    expect(back.references).toEqual(scene.references);
    expect(back.animations).toEqual(scene.animations);
  });

  it("traduz os valores marcadores do formato de geração em ausência", () => {
    const g = decompileScene(parseSceneOrThrow(bldcScene));
    const [root, a, b, c] = g.components as [typeof g.components[number], typeof g.components[number], typeof g.components[number], typeof g.components[number]];
    root.parent = "";
    root.geometry = { kind: "none" };
    a.color = "";
    a.instances = [];
    a.explode = { direction: { x: 0, y: 0, z: 0 }, distance: -1, order: -1 };
    a.geometry = { kind: "box", size: { x: 10, y: 20, z: 30 }, bevel: 0 };
    a.specs = [{ key: "massa", value: 12, unit: "", nature: "estimated", referenceId: "" }];
    b.explode = { direction: { x: 0, y: 0, z: 0 }, distance: 0, order: 0 };   // zero é valor, não marcador
    c.explode = { direction: { x: 0, y: 0, z: 1 }, distance: -1, order: 250 };
    g.connections = [{ from: a.id, to: b.id, kind: "fixed", label: "" }];
    g.references = [{ id: "r1", title: "Conhecimento do modelo", kind: "model_knowledge", url: "", note: "" }];

    const { scene, report } = compileGenerated(g, "x");
    const by = (id: string) => scene.components.find((p) => p.id === id)!;
    expect(report.droppedRefs).toBe(0);                       // "" na raiz não conta como referência perdida
    expect(by(root.id).parent).toBeNull();
    expect(by(root.id)).not.toHaveProperty("geometry");
    expect(by(a.id)).not.toHaveProperty("color");
    expect(by(a.id)).not.toHaveProperty("instances");
    expect(by(a.id)).not.toHaveProperty("explode");
    expect(by(a.id).geometry).toEqual({ kind: "box", size: [10, 20, 30] });
    expect(by(a.id).specs).toEqual([{ key: "massa", value: 12, nature: "estimated" }]);
    expect(by(b.id).explode).toEqual({ distance: 0, order: 0 });
    expect(by(c.id).explode).toEqual({ direction: [0, 0, 1], order: 100 });
    expect(scene.connections).toEqual([{ id: "c1", from: a.id, to: b.id, kind: "fixed" }]);
    expect(scene.references).toEqual([{ id: "r1", title: "Conhecimento do modelo", kind: "model_knowledge" }]);
    expect(validateScene(scene).issues.filter((i) => i.severity === "error")).toEqual([]);
  });

  it("o número de faces do cilindro (parafuso sextavado) sobrevive; 0 é o marcador de cilindro liso", () => {
    const g = decompileScene(parseSceneOrThrow(bldcScene));
    type P = (typeof g.components)[number];
    const [, a, b, c, d] = g.components as [P, P, P, P, P];
    const cyl = (segments: number) => ({ kind: "cylinder" as const, radius: 5, height: 8, axis: "z" as const, segments });
    a.geometry = cyl(6);
    b.geometry = cyl(0);
    c.geometry = cyl(3);      // abaixo do mínimo do formato: não é uma escolha válida, vira cilindro liso
    d.geometry = cyl(500);    // acima do máximo: limitado, nunca descartado
    const { scene } = compileGenerated(g, "x");
    const by = (id: string) => scene.components.find((p) => p.id === id)!.geometry;
    expect(by(a.id)).toEqual({ kind: "cylinder", radius: 5, height: 8, axis: "z", segments: 6 });
    expect(by(b.id)).toEqual({ kind: "cylinder", radius: 5, height: 8, axis: "z" });
    expect(by(c.id)).toEqual({ kind: "cylinder", radius: 5, height: 8, axis: "z" });
    expect(by(d.id)).toEqual({ kind: "cylinder", radius: 5, height: 8, axis: "z", segments: 128 });
    expect(validateScene(scene).issues.filter((i) => i.severity === "error")).toEqual([]);
  });

  it("um pai inexistente vira raiz e é contado como referência descartada", () => {
    const g = decompileScene(parseSceneOrThrow(bldcScene));
    g.components[3]!.parent = "nao-existe";
    const { scene, report } = compileGenerated(g, "x");
    expect(report.droppedRefs).toBe(1);
    expect(scene.components[3]!.parent).toBeNull();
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
    g.connections.push({ from: "fantasma", to: g.components[0]!.id, kind: "fixed", label: "" });
    g.components[2]!.position = { x: Number.NaN, y: 1, z: 2 };
    const { scene, report } = compileGenerated(g, "x");
    expect(report.droppedRefs).toBeGreaterThan(0);
    expect(validateScene(scene).ok).toBe(true);
  });
});
