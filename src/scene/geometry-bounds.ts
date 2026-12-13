import { Box3, Euler, Matrix4, Quaternion, Vector3 } from "three";
import type { Axis, Component, Geometry, TechnatomyScene } from "./schema";

const DEG = Math.PI / 180;

/** semi-extensões locais (mm) de uma geometria alinhada ao seu eixo */
export function localHalfExtents(g: Geometry): Vector3 {
  const along = (axis: Axis, radial: number, half: number) =>
    axis === "x" ? new Vector3(half, radial, radial) : axis === "y" ? new Vector3(radial, half, radial) : new Vector3(radial, radial, half);
  switch (g.kind) {
    case "box":
      return new Vector3(g.size[0] / 2, g.size[1] / 2, g.size[2] / 2);
    case "cylinder":
      return along(g.axis, g.radius, g.height / 2);
    case "tube":
      return along(g.axis, g.outerRadius, g.height / 2);
    case "cone":
      return along(g.axis, Math.max(g.radiusBottom, g.radiusTop), g.height / 2);
    case "sphere":
      return new Vector3(g.radius, g.radius, g.radius);
    case "torus":
      return along(g.axis, g.radius + g.tube, g.tube);
    case "gear": {
      const ra = (g.teeth * g.module) / 2 + g.module;
      return along(g.axis, ra, g.width / 2);
    }
    case "lathe": {
      const r = Math.max(...g.profile.map((p) => p[0]));
      const zs = g.profile.map((p) => p[1]);
      const half = (Math.max(...zs) - Math.min(...zs)) / 2;
      return along(g.axis, r, Math.max(half, 0.01));
    }
    case "extrude": {
      const xs = g.points.map((p) => Math.abs(p[0]));
      const ys = g.points.map((p) => Math.abs(p[1]));
      const hx = Math.max(...xs);
      const hy = Math.max(...ys);
      const hd = g.depth / 2;
      return g.axis === "x" ? new Vector3(hd, hx, hy) : g.axis === "y" ? new Vector3(hx, hd, hy) : new Vector3(hx, hy, hd);
    }
    case "coil":
      return along(g.axis, g.radius + g.wireRadius, g.length / 2);
  }
}

/** centro local da geometria (lathe pode não ser centrado) */
export function localCenter(g: Geometry): Vector3 {
  if (g.kind === "lathe") {
    const zs = g.profile.map((p) => p[1]);
    const mid = (Math.max(...zs) + Math.min(...zs)) / 2;
    return g.axis === "x" ? new Vector3(mid, 0, 0) : g.axis === "y" ? new Vector3(0, mid, 0) : new Vector3(0, 0, mid);
  }
  return new Vector3();
}

export function localMatrix(c: Pick<Component, "position" | "rotation">): Matrix4 {
  const q = new Quaternion().setFromEuler(new Euler(c.rotation[0] * DEG, c.rotation[1] * DEG, c.rotation[2] * DEG, "XYZ"));
  return new Matrix4().compose(new Vector3(...c.position), q, new Vector3(1, 1, 1));
}

/** matrizes de mundo de todos os componentes (compõe a hierarquia); assume grafo já validado sem ciclos */
export function worldMatrices(scene: TechnatomyScene): Map<string, Matrix4> {
  const byId = new Map(scene.components.map((c) => [c.id, c]));
  const out = new Map<string, Matrix4>();
  const resolve = (cid: string, depth = 0): Matrix4 => {
    const cached = out.get(cid);
    if (cached) return cached;
    const c = byId.get(cid);
    if (!c || depth > 64) return new Matrix4();
    const local = localMatrix(c);
    const m = c.parent && byId.has(c.parent) ? resolve(c.parent, depth + 1).clone().multiply(local) : local;
    out.set(cid, m);
    return m;
  };
  for (const c of scene.components) resolve(c.id);
  return out;
}

/** AABB de mundo de um componente com geometria (inclui instâncias) */
export function worldBox(c: Component, world: Matrix4): Box3 | null {
  if (!c.geometry) return null;
  const h = localHalfExtents(c.geometry);
  const ctr = localCenter(c.geometry);
  const offsets = c.instances && c.instances.length ? c.instances : [[0, 0, 0] as const];
  const box = new Box3();
  for (const o of offsets) {
    const local = new Box3(
      new Vector3(ctr.x - h.x + o[0], ctr.y - h.y + o[1], ctr.z - h.z + o[2]),
      new Vector3(ctr.x + h.x + o[0], ctr.y + h.y + o[1], ctr.z + h.z + o[2]),
    );
    box.union(local.applyMatrix4(world));
  }
  return box;
}

export function sceneBox(scene: TechnatomyScene): Box3 {
  const w = worldMatrices(scene);
  const box = new Box3();
  for (const c of scene.components) {
    const b = worldBox(c, w.get(c.id)!);
    if (b) box.union(b);
  }
  return box;
}
