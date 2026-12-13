import { describe, expect, it } from "vitest";
import { DEMO_SCENES } from "@/scene/demos";
import { validateScene } from "@/scene/validate";
import { evaluateMotion, pistonPinDistance, rodAngle, sliderCrankOffset } from "@/scene/kinematics";

describe("cenas curadas", () => {
  for (const [id, scene] of Object.entries(DEMO_SCENES)) {
    it(`${id} passa na validação estrutural e semântica`, () => {
      const r = validateScene(scene);
      const errors = r.issues.filter((i) => i.severity === "error");
      expect(errors, JSON.stringify(errors, null, 2)).toEqual([]);
      expect(r.ok).toBe(true);
      expect(r.stats!.geometric).toBeGreaterThan(10);
    });
  }
});

describe("validação semântica", () => {
  const base = DEMO_SCENES["bldc-outrunner-2212"]!;
  it("rejeita pai inexistente", () => {
    const s = structuredClone(base);
    s.components.push({ id: "orphan", name: "x", parent: "nope", category: "structure", geometry: { kind: "sphere", radius: 1 } });
    const r = validateScene(s);
    expect(r.ok).toBe(false);
    expect(r.issues.some((i) => i.code === "missing_parent")).toBe(true);
  });
  it("rejeita ciclo na hierarquia", () => {
    const s = structuredClone(base);
    s.components.push({ id: "a1", name: "a", parent: "b1", category: "assembly" }, { id: "b1", name: "b", parent: "a1", category: "assembly" });
    expect(validateScene(s).issues.some((i) => i.code === "cycle")).toBe(true);
  });
  it("rejeita alegação de simulação validada sem referências", () => {
    const s = structuredClone(base);
    s.representation = "validated_engineering_simulation";
    s.references = [];
    expect(validateScene(s).issues.some((i) => i.code === "unsupported_claim")).toBe(true);
  });
  it("alerta dado 'datasheet' sem fonte", () => {
    const s = structuredClone(base);
    s.components[0]!.specs = [{ key: "Kv", value: 920, nature: "datasheet" }];
    expect(validateScene(s).issues.some((i) => i.code === "unsourced_claim")).toBe(true);
  });
  it("rejeita biela menor que a manivela", () => {
    const s = structuredClone(DEMO_SCENES["engine-inline4-otto"]!);
    s.animations![0]!.motions.push({ type: "slider_crank", component: "piston-1", axis: "z", crankRadius: 50, rodLength: 40 });
    expect(validateScene(s).issues.some((i) => i.code === "kinematics")).toBe(true);
  });
  it("rejeita schema inválido sem lançar exceção", () => {
    const r = validateScene({ tsf: "9", components: [] });
    expect(r.ok).toBe(false);
    expect(r.issues.length).toBeGreaterThan(0);
  });
});

describe("cinemática biela-manivela", () => {
  const r = 43, L = 143;
  it("PMS e PMI", () => {
    expect(sliderCrankOffset(0, r, L)).toBeCloseTo(0, 9);
    expect(sliderCrankOffset(Math.PI, r, L)).toBeCloseTo(2 * r, 9);
  });
  it("comprimento da biela é preservado em todo o ciclo", () => {
    for (let k = 0; k < 360; k += 7) {
      const t = (k * Math.PI) / 180;
      const pinV = r * Math.sin(t), pinA = r * Math.cos(t);
      const s = pistonPinDistance(t, r, L);
      expect(Math.hypot(pinV, s - pinA)).toBeCloseTo(L, 9);
    }
  });
  it("aos 90° o pistão já percorreu mais da metade do curso (assimetria λ = r/L)", () => {
    const x = sliderCrankOffset(Math.PI / 2, r, L);
    expect(x).toBeGreaterThan(r);
    expect(x).toBeCloseTo(r + L - Math.sqrt(L * L - r * r), 9);
  });
  it("ângulo máximo da biela = asin(r/L)", () => {
    expect(rodAngle(Math.PI / 2, r, L)).toBeCloseTo(Math.asin(r / L), 9);
  });
  it("centro da biela coincide com a média dos olhais", () => {
    const d = evaluateMotion({ type: "connecting_rod", component: "rod", axis: "z", crankAxis: "x", crankRadius: r, rodLength: L, turnsPerCycle: 1, phaseDeg: 0 }, 0.25);
    // θ = 90°: grande olhal em (y=r, z=0), pequeno olhal em (0, s)
    const s = pistonPinDistance(Math.PI / 2, r, L);
    expect(d.offset![1]).toBeCloseTo(r / 2, 9);
    expect(d.offset![2] + (r + L / 2)).toBeCloseTo(s / 2, 9);
  });
  it("envelope de brilho é contínuo (sem 'pop')", () => {
    const m = { type: "glow" as const, component: "c", cyclesPerCycle: 1, phaseDeg: 0, duty: 0.25 };
    expect(evaluateMotion(m, 0).glow).toBeCloseTo(0, 9);
    expect(evaluateMotion(m, 0.125).glow).toBeCloseTo(1, 9);
    expect(evaluateMotion(m, 0.25).glow).toBeCloseTo(0, 9);
  });
});
