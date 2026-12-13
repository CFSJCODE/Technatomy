/**
 * Motor de animação puro: pose(φ) para cada componente animado.
 *
 * Adaptado do contrato `render(t)` puro do Teardown (github.com/elvarofficial/teardown, MIT © 2026 elvarofficial):
 * nenhum estado entre quadros, nenhum Math.random, um único escalar dirige tudo. A biela-manivela usa a
 * mesma solução exata de sims/v8-shared/kin.js:  s(θ) = r·cosθ + √(L² − r²·sin²θ).
 *
 * Convenção: deslocamentos e rotações são expressos no referencial do PAI do componente e aplicados
 * sobre a pose de repouso declarada no TSF (que para pistões e bielas é o PMS).
 */
import type { Animation, Axis, Motion } from "./schema";

export type V3 = [number, number, number];
export interface MotionDelta {
  /** rotação adicional (rad) ao redor de um eixo que passa pela origem do componente (ou pelo pivot) */
  rotate?: { axis: Axis; angle: number; pivot?: V3 };
  /** deslocamento adicional em mm */
  offset?: V3;
  /** intensidade emissiva 0..1 */
  glow?: number;
}

const TAU = Math.PI * 2;
const DEG = Math.PI / 180;
const frac = (x: number) => x - Math.floor(x);
const IDX: Record<Axis, 0 | 1 | 2> = { x: 0, y: 1, z: 2 };

export function axisVector(axis: Axis, length: number): V3 {
  const v: V3 = [0, 0, 0];
  v[IDX[axis]] = length;
  return v;
}

/** terceiro eixo ortogonal e se (c, v, a) forma uma base destra cíclica */
export function thirdAxis(a: Axis, c: Axis): { v: Axis; cyclic: boolean } {
  const all: Axis[] = ["x", "y", "z"];
  const v = all.find((x) => x !== a && x !== c)!;
  const order = `${c}${v}${a}`;
  return { v, cyclic: order === "xyz" || order === "yzx" || order === "zxy" };
}

/** distância do pino do pistão ao eixo do virabrequim (mm) */
export function pistonPinDistance(theta: number, r: number, L: number): number {
  return r * Math.cos(theta) + Math.sqrt(L * L - (r * Math.sin(theta)) ** 2);
}

/** deslocamento do pistão a partir do PMS (mm): 0 no PMS, 2r no PMI */
export function sliderCrankOffset(theta: number, r: number, L: number): number {
  return r + L - pistonPinDistance(theta, r, L);
}

/** inclinação da biela em relação ao eixo do cilindro (rad) */
export function rodAngle(theta: number, r: number, L: number): number {
  return Math.atan2(r * Math.sin(theta), pistonPinDistance(theta, r, L) - r * Math.cos(theta));
}

export function evaluateMotion(m: Motion, phase: number): MotionDelta {
  switch (m.type) {
    case "rotate":
      return { rotate: { axis: m.axis, angle: phase * m.turnsPerCycle * TAU + m.phaseDeg * DEG, pivot: m.pivot } };
    case "slider_crank": {
      const theta = phase * m.turnsPerCycle * TAU + m.phaseDeg * DEG;
      return { offset: axisVector(m.axis, -sliderCrankOffset(theta, m.crankRadius, m.rodLength)) };
    }
    case "connecting_rod": {
      const theta = phase * m.turnsPerCycle * TAU + m.phaseDeg * DEG;
      const r = m.crankRadius;
      const L = m.rodLength;
      const s = pistonPinDistance(theta, r, L);
      const { v, cyclic } = thirdAxis(m.axis, m.crankAxis);
      // centro da biela (média dos olhais) menos o centro em repouso (PMS)
      const da = (r * Math.cos(theta) + s) / 2 - (r + L / 2);
      const dv = (r * Math.sin(theta)) / 2;
      const off: V3 = [0, 0, 0];
      off[IDX[m.axis]] = da;
      off[IDX[v]] = dv;
      const beta = rodAngle(theta, r, L);
      return { offset: off, rotate: { axis: m.crankAxis, angle: cyclic ? beta : -beta } };
    }
    case "oscillate":
      return { offset: axisVector(m.axis, m.amplitude * Math.sin(phase * m.cyclesPerCycle * TAU + m.phaseDeg * DEG)) };
    case "glow": {
      const u = frac(phase * m.cyclesPerCycle + m.phaseDeg / 360);
      // envelope com ataque e decaimento suaves (regra anti-"pop" dos envelopes do Anatomy kit/gl.mjs)
      const x = u / m.duty;
      return { glow: x <= 1 ? Math.sin(Math.PI * x) ** 2 : 0 };
    }
  }
}

/** avalia todos os movimentos de uma animação; vários movimentos no mesmo componente são combinados */
export function evaluateAnimation(anim: Animation, phase: number): Map<string, MotionDelta[]> {
  const out = new Map<string, MotionDelta[]>();
  for (const m of anim.motions) {
    const list = out.get(m.component) ?? [];
    list.push(evaluateMotion(m, phase));
    out.set(m.component, list);
  }
  return out;
}
