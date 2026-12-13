/**
 * Vista explodida genérica.
 *
 * Ideias combinadas:
 *  - Teardown (gvsrusa, MIT): "a pilha é a explicação" — cada camada se afasta ao longo do eixo em que foi montada,
 *    na ordem em que um técnico a removeria (campo `explode.order`).
 *  - Teardown (elvarofficial, MIT): um único escalar `e` (0 montado, 1 explodido) dirige tudo.
 *  - Para componentes sem direção declarada, a direção é radial: do centro da montagem-pai para o centro do
 *    componente (subárvore), o que separa naturalmente bobinas de um estator ou ímãs de um rotor.
 *
 * Funções puras (sem WebGL), testáveis em Node.
 */
import { Box3, Matrix4, Quaternion, Vector3 } from "three";
import type { TechnatomyScene } from "@/scene/schema";
import { sceneBox, worldBox, worldMatrices } from "@/scene/geometry-bounds";

export interface ExplodePlan {
  /** deslocamento total no referencial do pai (mm) quando o componente está totalmente explodido */
  offset: Vector3;
  /** estágio (0 = primeiro a sair) */
  order: number;
}

export function planExplode(scene: TechnatomyScene): { plan: Map<string, ExplodePlan>; stages: number } {
  const world = worldMatrices(scene);
  const byId = new Map(scene.components.map((c) => [c.id, c]));
  const children = new Map<string, string[]>();
  for (const c of scene.components) if (c.parent) children.set(c.parent, [...(children.get(c.parent) ?? []), c.id]);

  const subtree = new Map<string, Box3>();
  const boxOf = (cid: string): Box3 => {
    const cached = subtree.get(cid);
    if (cached) return cached;
    const c = byId.get(cid)!;
    const b = worldBox(c, world.get(cid)!) ?? new Box3();
    for (const k of children.get(cid) ?? []) b.union(boxOf(k));
    subtree.set(cid, b);
    return b;
  };

  const ext = sceneBox(scene).getSize(new Vector3());
  const extent = Math.max(ext.x, ext.y, ext.z) || 1;
  const depthOf = (cid: string): number => {
    let d = 0;
    let cur = byId.get(cid)?.parent ?? null;
    while (cur && d < 64) {
      d++;
      cur = byId.get(cur)?.parent ?? null;
    }
    return d;
  };

  const plan = new Map<string, ExplodePlan>();
  let stages = 1;
  for (const c of scene.components) {
    if (!c.parent) continue;
    const depth = depthOf(c.id);
    const parentWorld = world.get(c.parent) ?? new Matrix4();
    const parentRot = new Quaternion();
    parentWorld.decompose(new Vector3(), parentRot, new Vector3());
    const toParent = parentRot.clone().invert();

    let dir: Vector3;
    if (c.explode?.direction) {
      dir = new Vector3(...c.explode.direction);
    } else {
      const cc = boxOf(c.id).getCenter(new Vector3());
      const pc = boxOf(c.parent).getCenter(new Vector3());
      dir = cc.sub(pc).applyQuaternion(toParent);
      if (dir.length() < extent * 0.01) dir = new Vector3(0, 0, 1).applyQuaternion(toParent);
    }
    if (dir.lengthSq() === 0) dir.set(0, 0, 1);
    dir.normalize();
    const distance = c.explode?.distance ?? (extent * 0.22) / depth;
    const order = c.explode?.order ?? Math.max(0, depth - 1);
    stages = Math.max(stages, order + 1);
    plan.set(c.id, { offset: dir.multiplyScalar(distance), order });
  }
  return { plan, stages };
}

/** fração [0,1] do deslocamento de um componente num estágio, para o fator global e ∈ [0,1] */
export function stageFactor(e: number, order: number, stages: number): number {
  // estágios se sobrepõem 50% para um movimento contínuo (sem paradas bruscas)
  const span = 1 / (stages * 0.5 + 0.5);
  const start = order * span * 0.5;
  const x = Math.min(1, Math.max(0, (e - start) / span));
  return x * x * (3 - 2 * x); // smoothstep
}
