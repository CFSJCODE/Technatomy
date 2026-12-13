/**
 * TechnatomyViewer — motor de visualização independente de React.
 *
 * Grafo de cena por componente:   parentNode → node (pose de repouso + explodida) → anim (movimento) → mesh
 * Modos de renderização: solid (PBR), xray (transparência + arestas), wireframe, technical
 * (4 tons + arestas ciano — homenagem ao "modo técnico" isométrico do Anatomy).
 */
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import type { TechnatomyScene } from "@/scene/schema";
import { evaluateAnimation, type MotionDelta } from "@/scene/kinematics";
import { sceneBox } from "@/scene/geometry-bounds";
import { buildGeometry } from "./geometry";
import { makeMaterial } from "./materials";
import { planExplode, stageFactor, type ExplodePlan } from "./explode";

export type RenderMode = "solid" | "xray" | "wireframe" | "technical";
export type CameraKind = "perspective" | "orthographic";
export type ViewPreset = "iso" | "front" | "top" | "right";
export type SectionAxis = "x" | "y" | "z";

interface Part {
  id: string;
  node: THREE.Group;
  anim: THREE.Group;
  mesh?: THREE.Mesh | THREE.InstancedMesh;
  edges?: THREE.LineSegments;
  material?: THREE.MeshStandardMaterial;
  baseColor?: THREE.Color;
  rest: THREE.Vector3;
  explode?: ExplodePlan;
  glow: number;
}

export interface ViewerEvents {
  onSelect?: (id: string | null) => void;
  onHover?: (id: string | null) => void;
  onFrame?: (info: { fps: number; phase: number; explode: number }) => void;
}

const DEG = Math.PI / 180;
const ACCENT = new THREE.Color("#2dd4bf");

export class TechnatomyViewer {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  private persp: THREE.PerspectiveCamera;
  private ortho: THREE.OrthographicCamera;
  private camera: THREE.PerspectiveCamera | THREE.OrthographicCamera;
  private controls: OrbitControls;
  private root = new THREE.Group();
  private parts = new Map<string, Part>();
  private data: TechnatomyScene | null = null;
  private stages = 1;
  private extent = 100;
  private center = new THREE.Vector3();
  /** esfera que enquadra a cena montada E explodida */
  private frame = new THREE.Sphere(new THREE.Vector3(), 100);
  private raf = 0;
  private lastT = 0;
  private fpsAcc = { frames: 0, time: 0, fps: 0 };
  private disposed = false;
  private reducedMotion: boolean;

  // estado
  private explodeTarget = 0;
  private explodeValue = 0;
  private mode: RenderMode = "solid";
  private selected: string | null = null;
  private hovered: string | null = null;
  private isolated: Set<string> | null = null;
  private animationId: string | null = null;
  private playing = false;
  private speed = 1;
  private phase = 0;
  private section: { axis: SectionAxis; offset: number; enabled: boolean } = { axis: "x", offset: 0, enabled: false };
  private clipPlane = new THREE.Plane(new THREE.Vector3(-1, 0, 0), 0);
  private camTween: { from: THREE.Vector3; to: THREE.Vector3; tFrom: THREE.Vector3; tTo: THREE.Vector3; t: number; dur: number } | null = null;
  private pointer = new THREE.Vector2();
  private raycaster = new THREE.Raycaster();
  private downAt: { x: number; y: number } | null = null;

  constructor(
    private canvas: HTMLCanvasElement,
    private events: ViewerEvents = {},
  ) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true, powerPreference: "high-performance" });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.localClippingEnabled = true;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;

    this.scene.background = new THREE.Color("#0a0e14");
    this.persp = new THREE.PerspectiveCamera(35, 1, 0.1, 1e6);
    this.ortho = new THREE.OrthographicCamera(-1, 1, 1, -1, -1e6, 1e6);
    this.persp.up.set(0, 0, 1);
    this.ortho.up.set(0, 0, 1);
    this.camera = this.persp;
    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enableDamping = !this.reducedMotion;
    this.controls.dampingFactor = 0.12;

    // iluminação de estúdio neutra (não compete com cores que carregam significado)
    this.scene.add(new THREE.HemisphereLight("#dfe9f3", "#1a2230", 1.1));
    const key = new THREE.DirectionalLight("#ffffff", 2.2);
    key.position.set(1, -1.5, 2);
    this.scene.add(key);
    const rim = new THREE.DirectionalLight("#9fd8ff", 0.8);
    rim.position.set(-2, 1.5, 1);
    this.scene.add(rim);
    this.scene.add(this.root);
    // mapa de ambiente neutro: metais PBR precisam de algo para refletir
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.55;
    pmrem.dispose();

    canvas.addEventListener("pointermove", this.onPointerMove);
    canvas.addEventListener("pointerdown", this.onPointerDown);
    canvas.addEventListener("pointerup", this.onPointerUp);
    this.resize();
    this.loop(performance.now());
  }

  /* ------------------------------------------------------------------ carregamento */
  load(scene: TechnatomyScene) {
    this.clear();
    this.data = scene;
    const box = sceneBox(scene);
    this.extent = Math.max(...box.getSize(new THREE.Vector3()).toArray()) || 100;
    box.getCenter(this.center);
    const { plan, stages } = planExplode(scene);
    this.stages = stages;

    const groups = new Map<string, Part>();
    for (const c of scene.components) {
      const node = new THREE.Group();
      node.name = c.id;
      node.position.set(...c.position);
      node.rotation.set(c.rotation[0] * DEG, c.rotation[1] * DEG, c.rotation[2] * DEG, "XYZ");
      const anim = new THREE.Group();
      node.add(anim);
      const part: Part = { id: c.id, node, anim, rest: node.position.clone(), explode: plan.get(c.id), glow: 0 };
      if (c.geometry) {
        const geo = buildGeometry(c.geometry);
        const mat = makeMaterial(c.material, c.color);
        let mesh: THREE.Mesh | THREE.InstancedMesh;
        if (c.instances && c.instances.length) {
          const im = new THREE.InstancedMesh(geo, mat, c.instances.length);
          const m = new THREE.Matrix4();
          c.instances.forEach((o, i) => im.setMatrixAt(i, m.makeTranslation(o[0], o[1], o[2])));
          im.instanceMatrix.needsUpdate = true;
          im.computeBoundingSphere();
          im.computeBoundingBox();
          mesh = im;
        } else {
          mesh = new THREE.Mesh(geo, mat);
        }
        mesh.userData.componentId = c.id;
        const edges = new THREE.LineSegments(
          new THREE.EdgesGeometry(geo, 28),
          new THREE.LineBasicMaterial({ color: ACCENT, transparent: true, opacity: 0.85 }),
        );
        edges.visible = false;
        if (!(mesh instanceof THREE.InstancedMesh)) mesh.add(edges);
        anim.add(mesh);
        part.mesh = mesh;
        part.edges = edges;
        part.material = mat;
        part.baseColor = mat.color.clone();
      }
      groups.set(c.id, part);
    }
    for (const c of scene.components) {
      const p = groups.get(c.id)!;
      const parent = c.parent ? groups.get(c.parent) : undefined;
      (parent ? parent.anim : this.root).add(p.node);
    }
    this.parts = groups;
    this.animationId = scene.animations[0]?.id ?? null;
    this.explodeValue = this.explodeTarget = 0;
    this.phase = 0;
    // enquadramento: pose montada ∪ pose totalmente explodida
    this.root.updateMatrixWorld(true);
    const fb = new THREE.Box3().setFromObject(this.root);
    for (const p of this.parts.values()) if (p.explode) p.node.position.copy(p.rest).add(p.explode.offset);
    this.root.updateMatrixWorld(true);
    fb.union(new THREE.Box3().setFromObject(this.root));
    for (const p of this.parts.values()) p.node.position.copy(p.rest);
    fb.getBoundingSphere(this.frame);
    this.center.copy(this.frame.center);
    this.applyMode();
    this.applySection();
    this.setView("iso", true);
  }

  private clear() {
    this.root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry) m.geometry.dispose();
      const mat = (m as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
      if (Array.isArray(mat)) mat.forEach((x) => x.dispose());
      else mat?.dispose();
    });
    this.root.clear();
    this.parts.clear();
    this.selected = this.hovered = null;
    this.isolated = null;
  }

  /* ------------------------------------------------------------------ controles públicos */
  setExplode(e: number, immediate = false) {
    this.explodeTarget = Math.min(1, Math.max(0, e));
    if (immediate || this.reducedMotion) this.explodeValue = this.explodeTarget;
  }
  getExplode() {
    return this.explodeTarget;
  }
  setMode(mode: RenderMode) {
    this.mode = mode;
    this.applyMode();
  }
  setAnimation(id: string | null) {
    this.animationId = id;
  }
  play(on = true) {
    this.playing = on;
  }
  isPlaying() {
    return this.playing;
  }
  setSpeed(s: number) {
    this.speed = s;
  }
  setPhase(p: number) {
    this.phase = ((p % 1) + 1) % 1;
  }
  getPhase() {
    return this.phase;
  }
  setSection(axis: SectionAxis, offset: number, enabled: boolean) {
    this.section = { axis, offset, enabled };
    this.applySection();
  }
  /** offset normalizado −1..1 → posição em mm ao longo do eixo, relativo ao centro da cena */
  private applySection() {
    const n = this.section.axis === "x" ? new THREE.Vector3(-1, 0, 0) : this.section.axis === "y" ? new THREE.Vector3(0, -1, 0) : new THREE.Vector3(0, 0, -1);
    const c = this.center[this.section.axis];
    const pos = c + this.section.offset * this.extent * 0.6;
    this.clipPlane.set(n, pos);
    const planes = this.section.enabled ? [this.clipPlane] : [];
    for (const p of this.parts.values()) if (p.material) p.material.clippingPlanes = planes;
  }
  select(id: string | null, emit = false) {
    this.selected = id && this.parts.has(id) ? id : null;
    this.applyHighlight();
    if (emit) this.events.onSelect?.(this.selected);
  }
  getSelected() {
    return this.selected;
  }
  /** isola um conjunto de componentes (com seus descendentes); null mostra tudo */
  isolate(ids: string[] | null) {
    if (!ids || !ids.length || !this.data) {
      this.isolated = null;
    } else {
      const keep = new Set<string>();
      const kids = new Map<string, string[]>();
      for (const c of this.data.components) if (c.parent) kids.set(c.parent, [...(kids.get(c.parent) ?? []), c.id]);
      const walk = (i: string) => {
        keep.add(i);
        (kids.get(i) ?? []).forEach(walk);
      };
      ids.forEach(walk);
      this.isolated = keep;
    }
    this.applyMode();
  }
  setCameraKind(kind: CameraKind) {
    const target = this.controls.target.clone();
    const pos = this.camera.position.clone();
    this.camera = kind === "perspective" ? this.persp : this.ortho;
    this.camera.position.copy(pos);
    this.controls.object = this.camera;
    this.controls.target.copy(target);
    this.resize();
  }
  getCameraKind(): CameraKind {
    return this.camera === this.persp ? "perspective" : "orthographic";
  }
  setView(preset: ViewPreset, immediate = false) {
    const d = (this.frame.radius / Math.sin((this.persp.fov * DEG) / 2)) * 1.05;
    const dir =
      preset === "iso" ? new THREE.Vector3(1, -1, 0.82).normalize() : preset === "front" ? new THREE.Vector3(0, -1, 0.0001) : preset === "top" ? new THREE.Vector3(0.0001, -0.0001, 1) : new THREE.Vector3(1, 0, 0.0001);
    const to = this.center.clone().addScaledVector(dir, d);
    if (immediate || this.reducedMotion) {
      this.camera.position.copy(to);
      this.controls.target.copy(this.center);
      this.camTween = null;
    } else {
      this.camTween = { from: this.camera.position.clone(), to, tFrom: this.controls.target.clone(), tTo: this.center.clone(), t: 0, dur: 0.6 };
    }
    this.resize();
  }
  /** voa até o componente selecionado mantendo a direção de visada (preserva orientação espacial) */
  focus(id: string) {
    const p = this.parts.get(id);
    if (!p) return;
    const box = new THREE.Box3().setFromObject(p.node);
    if (box.isEmpty()) return;
    const c = box.getCenter(new THREE.Vector3());
    const r = Math.max(...box.getSize(new THREE.Vector3()).toArray()) || this.extent * 0.1;
    const dir = this.camera.position.clone().sub(this.controls.target).normalize();
    const to = c.clone().addScaledVector(dir, r * 3.2);
    if (this.reducedMotion) {
      this.camera.position.copy(to);
      this.controls.target.copy(c);
    } else this.camTween = { from: this.camera.position.clone(), to, tFrom: this.controls.target.clone(), tTo: c, t: 0, dur: 0.6 };
  }
  /** posição em pixels do centro de um componente (para rótulos HTML ancorados) */
  screenPosition(id: string): { x: number; y: number; visible: boolean } | null {
    const p = this.parts.get(id);
    if (!p) return null;
    const box = new THREE.Box3().setFromObject(p.node);
    if (box.isEmpty()) return null;
    const v = box.getCenter(new THREE.Vector3()).project(this.camera);
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    return { x: (v.x * 0.5 + 0.5) * w, y: (-v.y * 0.5 + 0.5) * h, visible: v.z < 1 && Math.abs(v.x) <= 1 && Math.abs(v.y) <= 1 };
  }
  resize() {
    const w = this.canvas.clientWidth || 1, h = this.canvas.clientHeight || 1;
    this.renderer.setSize(w, h, false);
    const aspect = w / h;
    this.persp.aspect = aspect;
    this.persp.updateProjectionMatrix();
    const dist = this.camera.position.distanceTo(this.controls.target) || this.extent * 2.4;
    const half = dist * Math.tan((this.persp.fov * DEG) / 2);
    this.ortho.left = -half * aspect;
    this.ortho.right = half * aspect;
    this.ortho.top = half;
    this.ortho.bottom = -half;
    this.ortho.updateProjectionMatrix();
  }
  snapshot(): string {
    this.renderer.render(this.scene, this.camera);
    return this.canvas.toDataURL("image/png");
  }
  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    this.canvas.removeEventListener("pointermove", this.onPointerMove);
    this.canvas.removeEventListener("pointerdown", this.onPointerDown);
    this.canvas.removeEventListener("pointerup", this.onPointerUp);
    this.controls.dispose();
    this.clear();
    this.renderer.dispose();
  }

  /* ------------------------------------------------------------------ aparência */
  private applyMode() {
    for (const p of this.parts.values()) {
      const visible = !this.isolated || this.isolated.has(p.id);
      p.node.visible = true;
      if (!p.mesh || !p.material) continue;
      p.mesh.visible = visible;
      const m = p.material;
      m.wireframe = this.mode === "wireframe";
      const baseOpacity = m.userData.baseOpacity ?? (m.userData.baseOpacity = m.opacity);
      const baseTransparent = m.userData.baseTransparent ?? (m.userData.baseTransparent = m.transparent);
      if (this.mode === "xray") {
        m.transparent = true;
        m.opacity = 0.16;
        m.depthWrite = false;
      } else {
        m.transparent = baseTransparent;
        m.opacity = baseOpacity;
        m.depthWrite = true;
      }
      m.flatShading = this.mode === "technical";
      m.needsUpdate = true;
      if (p.edges) p.edges.visible = this.mode === "xray" || this.mode === "technical";
    }
    this.scene.background = new THREE.Color(this.mode === "technical" ? "#0b1622" : "#0a0e14");
    this.applyHighlight();
  }
  private applyHighlight() {
    for (const p of this.parts.values()) {
      if (!p.material || !p.baseColor) continue;
      const isSel = p.id === this.selected || (this.selected !== null && this.isDescendant(p.id, this.selected));
      const isHov = p.id === this.hovered;
      const m = p.material;
      const energy = m.userData.isEnergy ?? (m.userData.isEnergy = m.emissive.getHex() !== 0);
      if (!energy) {
        m.emissive.set(isSel ? ACCENT : isHov ? "#1d6f66" : "#000000");
        m.emissiveIntensity = isSel ? 0.55 : isHov ? 0.4 : 0;
      }
      if (this.selected && !isSel && this.mode !== "xray") {
        // atenua o restante, mantendo contexto (foco + contexto)
        m.color.copy(p.baseColor).multiplyScalar(0.45);
      } else m.color.copy(p.baseColor);
      if (p.edges) (p.edges.material as THREE.LineBasicMaterial).color.set(isSel ? "#ffffff" : ACCENT);
    }
  }
  private isDescendant(id: string, ancestor: string): boolean {
    let cur = this.data?.components.find((c) => c.id === id)?.parent ?? null;
    let guard = 0;
    while (cur && guard++ < 64) {
      if (cur === ancestor) return true;
      cur = this.data?.components.find((c) => c.id === cur)?.parent ?? null;
    }
    return false;
  }

  /* ------------------------------------------------------------------ interação */
  private pick(ev: PointerEvent): string | null {
    const r = this.canvas.getBoundingClientRect();
    this.pointer.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const meshes: THREE.Object3D[] = [];
    for (const p of this.parts.values()) if (p.mesh && p.mesh.visible) meshes.push(p.mesh);
    const hits = this.raycaster.intersectObjects(meshes, false);
    for (const h of hits) {
      if (this.section.enabled && this.clipPlane.distanceToPoint(h.point) < 0) continue;
      const cid = h.object.userData.componentId as string | undefined;
      if (cid) return cid;
    }
    return null;
  }
  private onPointerMove = (ev: PointerEvent) => {
    if (ev.buttons) return;
    const id = this.pick(ev);
    if (id !== this.hovered) {
      this.hovered = id;
      this.canvas.style.cursor = id ? "pointer" : "";
      this.applyHighlight();
      this.events.onHover?.(id);
    }
  };
  private onPointerDown = (ev: PointerEvent) => {
    this.downAt = { x: ev.clientX, y: ev.clientY };
  };
  private onPointerUp = (ev: PointerEvent) => {
    if (!this.downAt) return;
    const moved = Math.hypot(ev.clientX - this.downAt.x, ev.clientY - this.downAt.y);
    this.downAt = null;
    if (moved > 4) return; // foi um arrasto de órbita
    this.select(this.pick(ev), true);
  };

  /* ------------------------------------------------------------------ laço */
  private loop = (t: number) => {
    if (this.disposed) return;
    this.raf = requestAnimationFrame(this.loop);
    const dt = Math.min(0.1, (t - (this.lastT || t)) / 1000);
    this.lastT = t;

    // explodida: aproximação exponencial (mola criticamente amortecida simplificada)
    const k = 1 - Math.exp(-dt * 7);
    this.explodeValue += (this.explodeTarget - this.explodeValue) * (this.reducedMotion ? 1 : k);

    const anim = this.data?.animations.find((a) => a.id === this.animationId) ?? null;
    if (anim && this.playing) this.phase = (this.phase + (dt * this.speed) / anim.cycleSeconds) % 1;
    const deltas: Map<string, MotionDelta[]> = anim ? evaluateAnimation(anim, this.phase) : new Map();

    for (const p of this.parts.values()) {
      // pose de repouso + explodida
      p.node.position.copy(p.rest);
      if (p.explode) {
        const f = stageFactor(this.explodeValue, p.explode.order, this.stages);
        p.node.position.addScaledVector(p.explode.offset, f);
      }
      // movimento
      p.anim.position.set(0, 0, 0);
      p.anim.quaternion.identity();
      let glow = 0;
      const list = deltas.get(p.id);
      if (list) {
        for (const d of list) {
          if (d.offset) p.anim.position.add(new THREE.Vector3(...d.offset));
          if (d.rotate) {
            const ax = d.rotate.axis === "x" ? new THREE.Vector3(1, 0, 0) : d.rotate.axis === "y" ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(0, 0, 1);
            const q = new THREE.Quaternion().setFromAxisAngle(ax, d.rotate.angle);
            if (d.rotate.pivot) {
              const pv = new THREE.Vector3(...d.rotate.pivot);
              p.anim.position.add(pv.clone().sub(pv.clone().applyQuaternion(q)));
            }
            p.anim.quaternion.premultiply(q);
          }
          if (d.glow !== undefined) glow = Math.max(glow, d.glow);
        }
      }
      if (p.material && p.material.userData.isEnergy) {
        p.material.emissiveIntensity = anim && (this.playing || this.phase > 0) ? 0.15 + glow * 2.2 : 0.15;
        p.material.opacity = anim ? 0.25 + glow * 0.7 : 0.6;
      } else if (p.material && list?.some((d) => d.glow !== undefined)) {
        p.material.emissive.set(ACCENT);
        p.material.emissiveIntensity = glow * 0.9;
      }
    }

    if (this.camTween) {
      const tw = this.camTween;
      tw.t = Math.min(1, tw.t + dt / tw.dur);
      const e = 1 - Math.pow(1 - tw.t, 3); // ease-out cúbico
      this.camera.position.lerpVectors(tw.from, tw.to, e);
      this.controls.target.lerpVectors(tw.tFrom, tw.tTo, e);
      if (tw.t >= 1) this.camTween = null;
      if (this.camera === this.ortho) this.resize();
    }
    this.controls.update();
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    if (this.renderer.domElement.width !== Math.floor(w * this.renderer.getPixelRatio())) this.resize();
    this.renderer.render(this.scene, this.camera);

    this.fpsAcc.frames++;
    this.fpsAcc.time += dt;
    if (this.fpsAcc.time >= 0.5) {
      this.fpsAcc.fps = this.fpsAcc.frames / this.fpsAcc.time;
      this.fpsAcc.frames = 0;
      this.fpsAcc.time = 0;
    }
    this.events.onFrame?.({ fps: this.fpsAcc.fps, phase: this.phase, explode: this.explodeValue });
    void h;
  };
}
