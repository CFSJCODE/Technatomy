/**
 * Construção determinística de geometria a partir do TSF.
 * Primitivas paramétricas inspiradas na biblioteca de sólidos do Anatomy (kit/iso-kit.mjs, kit/lathe.mjs,
 * MIT © 2026 Ryan) e no gerador de engrenagens do Teardown (sims/cessna-shared/gear.js, MIT © 2026 elvarofficial),
 * reescritas para malhas 3D (z-buffer) em vez de SVG com ordem de pintura.
 */
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import type { Axis, Geometry } from "@/scene/schema";

/** três.js constrói cilindros/tornos ao longo de +Y; converte para o eixo pedido (TSF usa Z para cima) */
function orientY(g: THREE.BufferGeometry, axis: Axis): THREE.BufferGeometry {
  if (axis === "z") g.rotateX(Math.PI / 2);
  else if (axis === "x") g.rotateZ(-Math.PI / 2);
  return g;
}
/** extrusões do three.js são no plano XY com profundidade em +Z */
function orientZ(g: THREE.BufferGeometry, axis: Axis): THREE.BufferGeometry {
  if (axis === "x") g.rotateY(Math.PI / 2);
  else if (axis === "y") g.rotateX(-Math.PI / 2);
  return g;
}


/**
 * Contorno de um sólido de revolução com as quinas arredondadas. Peças reais não têm aresta viva: o filete pega a luz
 * e é o que faz a borda parecer usinada. Os pontos colados (a 1% do filete) mantêm a normal da face plana intacta.
 */
function filletedProfile(rOuter: number, rInner: number, half: number, topOuter = rOuter): THREE.Vector2[] {
  const hollow = rInner > 0;
  const width = Math.min(rOuter - rInner, rOuter);
  const b = Math.max(0, Math.min(Math.min(rOuter, topOuter) * 0.06, half * 0.35, hollow ? width * 0.3 : Infinity));
  if (b < 1e-4) {
    return hollow
      ? [new THREE.Vector2(rInner, -half), new THREE.Vector2(rOuter, -half), new THREE.Vector2(topOuter, half), new THREE.Vector2(rInner, half), new THREE.Vector2(rInner, -half)]
      : [new THREE.Vector2(0, -half), new THREE.Vector2(rOuter, -half), new THREE.Vector2(topOuter, half), new THREE.Vector2(0, half)];
  }
  const pts: THREE.Vector2[] = [];
  const e = b * 0.01;
  const steps = 3;
  const arc = (cx: number, cy: number, a0: number, a1: number) => {
    for (let i = 0; i <= steps; i++) {
      const a = a0 + ((a1 - a0) * i) / steps;
      pts.push(new THREE.Vector2(cx + b * Math.cos(a), cy + b * Math.sin(a)));
    }
  };
  const start = hollow ? rInner + b : 0;
  // base: do centro (ou do furo) até a quina externa, sobe pela lateral, volta pelo topo
  pts.push(new THREE.Vector2(start, -half));
  pts.push(new THREE.Vector2(rOuter - b - e, -half));
  arc(rOuter - b, -half + b, -Math.PI / 2, 0);
  pts.push(new THREE.Vector2(topOuter, half - b - e));
  arc(topOuter - b, half - b, 0, Math.PI / 2);
  pts.push(new THREE.Vector2(start + (hollow ? e : 0), half));
  if (hollow) {
    arc(rInner + b, half - b, Math.PI / 2, Math.PI);
    pts.push(new THREE.Vector2(rInner, -half + b + e));
    arc(rInner + b, -half + b, Math.PI, Math.PI * 1.5);
  }
  return pts;
}

/** o torno enrola o UV em raios na tampa, o que estica a textura em "raios de sol"; nas tampas planas o UV passa a ser planar */
function planarCaps(geo: THREE.BufferGeometry, radius: number): THREE.BufferGeometry {
  const pos = geo.getAttribute("position");
  const nor = geo.getAttribute("normal");
  const uv = geo.getAttribute("uv");
  for (let i = 0; i < pos.count; i++) {
    if (Math.abs(nor.getY(i)) > 0.9) uv.setXY(i, pos.getX(i) / (2 * radius) + 0.5, pos.getZ(i) / (2 * radius) + 0.5);
  }
  uv.needsUpdate = true;
  return geo;
}

function gearShape(teeth: number, module: number, bore: number): THREE.Shape {
  const rp = (teeth * module) / 2;
  const ra = rp + module; // adendo
  const rr = rp - 1.25 * module; // dedendo
  const sh = new THREE.Shape();
  const da = (Math.PI * 2) / teeth;
  for (let i = 0; i < teeth; i++) {
    const a0 = i * da;
    // perfil trapezoidal aproximado do dente (não é evolvente exata — ver KNOWN_LIMITATIONS)
    const pts: [number, number][] = [
      [rr, a0],
      [rr, a0 + da * 0.2],
      [ra, a0 + da * 0.36],
      [ra, a0 + da * 0.64],
      [rr, a0 + da * 0.8],
    ];
    pts.forEach(([r, a], k) => {
      const x = r * Math.cos(a), y = r * Math.sin(a);
      if (i === 0 && k === 0) sh.moveTo(x, y);
      else sh.lineTo(x, y);
    });
  }
  sh.closePath();
  if (bore > 0) {
    const h = new THREE.Path();
    h.absarc(0, 0, bore, 0, Math.PI * 2, true);
    sh.holes.push(h);
  }
  return sh;
}

export function buildGeometry(g: Geometry): THREE.BufferGeometry {
  switch (g.kind) {
    case "box": {
      const [x, y, z] = g.size;
      // sem chanfro declarado, uma quina mínima (5% da menor dimensão): aresta perfeitamente viva não existe em peça real
      const bevel = Math.min(g.bevel ?? Math.min(x, y, z) * 0.05, Math.min(x, y, z) / 2 - 1e-3);
      return bevel > 0.01 ? new RoundedBoxGeometry(x, y, z, 2, bevel) : new THREE.BoxGeometry(x, y, z);
    }
    case "cylinder": {
      const seg = g.segments ?? 48;
      // poucos segmentos é uma escolha de forma (prisma, porca): sem filete, para não arredondar o que é facetado
      if (seg < 24) return orientY(new THREE.CylinderGeometry(g.radius, g.radius, g.height, seg), g.axis);
      return orientY(planarCaps(new THREE.LatheGeometry(filletedProfile(g.radius, 0, g.height / 2), seg), g.radius), g.axis);
    }
    case "cone":
      return orientY(new THREE.CylinderGeometry(g.radiusTop, g.radiusBottom, g.height, 48), g.axis);
    case "sphere":
      return new THREE.SphereGeometry(g.radius, 40, 24);
    case "torus": {
      const t = new THREE.TorusGeometry(g.radius, g.tube, 20, 64); // no plano XY → eixo Z
      return g.axis === "z" ? t : g.axis === "x" ? t.rotateY(Math.PI / 2) : t.rotateX(Math.PI / 2);
    }
    case "tube":
      return orientY(planarCaps(new THREE.LatheGeometry(filletedProfile(g.outerRadius, g.innerRadius, g.height / 2), 64), g.outerRadius), g.axis);
    case "lathe": {
      const pts = g.profile.map(([r, z]) => new THREE.Vector2(r, z));
      return orientY(new THREE.LatheGeometry(pts, 64), g.axis);
    }
    case "gear": {
      const geo = new THREE.ExtrudeGeometry(gearShape(g.teeth, g.module, g.bore), {
        depth: g.width,
        bevelEnabled: false,
        curveSegments: 16,
      });
      geo.translate(0, 0, -g.width / 2);
      return orientZ(geo, g.axis);
    }
    case "extrude": {
      const sh = new THREE.Shape(g.points.map(([x, y]) => new THREE.Vector2(x, y)));
      const geo = new THREE.ExtrudeGeometry(sh, { depth: g.depth, bevelEnabled: false });
      geo.translate(0, 0, -g.depth / 2);
      return orientZ(geo, g.axis);
    }
    case "coil": {
      const turns = g.turns;
      const n = Math.max(32, Math.round(turns * 24));
      const pts: THREE.Vector3[] = [];
      for (let i = 0; i <= n; i++) {
        const t = i / n;
        const a = t * turns * Math.PI * 2;
        pts.push(new THREE.Vector3(g.radius * Math.cos(a), g.radius * Math.sin(a), (t - 0.5) * g.length));
      }
      const geo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), n * 2, g.wireRadius, 8, false);
      return orientZ(geo, g.axis);
    }
  }
}
