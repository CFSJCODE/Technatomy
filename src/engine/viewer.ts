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
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { GTAOPass } from "three/addons/postprocessing/GTAOPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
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
  /** nomes das peças tornadas translúcidas para revelar a peça em foco (vazio = nenhuma) */
  onGhost?: (ids: string[]) => void;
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
  private key = new THREE.DirectionalLight("#fff6ea", 2.4);
  private floor: THREE.Group | null = null;
  /** oclusão ambiente (GTAO): só no modo sólido, com peças opacas e sem corte, para não confundir transparência e planos de corte */
  private composer: EffectComposer | null = null;
  private renderPass: RenderPass | null = null;
  private aoPass: GTAOPass | null = null;
  private aoEligible = true;
  private aoOn = true;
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
  /** peças renderizadas como "fantasma" porque encobrem a peça em foco (corte automático) */
  private ghosted = new Set<string>();
  /** peça revelada pelo corte automático (definida por focus(); acompanha a seleção; limpa ao desselecionar) */
  private focusId: string | null = null;
  private ghostKey = "";
  /** a câmera está num voo de foco (perto de uma peça). fit() encerra. */
  private focusActive = false;
  /** enquadramento automático: a câmera reenquadra a montagem quando ela muda de tamanho, até o usuário dar zoom ou pan */
  private auto = true;
  private fitRef = { dist: 0, target: new THREE.Vector3() };
  /** faixas do viewport cobertas por painéis flutuantes (px): o enquadramento usa só a área livre */
  private insets = { top: 0, bottom: 0 };
  private insetNow = { top: 0, bottom: 0 };
  private lastSize = { w: 0, h: 0 };
  private grid: THREE.GridHelper | null = null;
  private gridOn = true;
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
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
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
    this.controls.addEventListener("start", this.onOrbitStart);
    this.controls.addEventListener("end", this.onOrbitEnd);

    // iluminação de estúdio: luz principal quente e com sombra suave, contraluz fria, e o ambiente faz o resto
    this.scene.add(new THREE.HemisphereLight("#dfe9f3", "#1a2230", 0.45));
    this.key.position.set(1, -1.5, 2);
    this.key.castShadow = true;
    this.key.shadow.mapSize.set(2048, 2048);
    this.key.shadow.bias = -0.0003;
    this.key.shadow.normalBias = 0.02;
    this.key.shadow.radius = 4;
    this.scene.add(this.key, this.key.target);
    const rim = new THREE.DirectionalLight("#9fd8ff", 0.9);
    rim.position.set(-2, 1.5, 1);
    this.scene.add(rim);
    this.scene.add(this.root);
    // mapa de ambiente neutro: metais PBR precisam de algo para refletir
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 1.1;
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
        mesh.castShadow = mat.opacity >= 1; // vidro, fluido e brilho de energia não projetam sombra
        mesh.receiveShadow = true;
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
    this.buildGrid(fb);
    this.buildStage(fb);
    this.applyMode();
    this.applySection();
    this.setView("iso", true);
  }

  /** grade de chão discreta sob a montagem: referência espacial (escala e "para baixo") sem competir com as peças */
  private buildGrid(box: THREE.Box3) {
    if (this.grid) {
      this.scene.remove(this.grid);
      this.grid.geometry.dispose();
      (this.grid.material as THREE.Material).dispose();
      this.grid = null;
    }
    const size = Math.max(this.frame.radius * 5, 10);
    // passo em potência de 10 mm (1, 10, 100…), para a grade funcionar como régua
    const step = Math.pow(10, Math.max(0, Math.round(Math.log10(size / 30))));
    const divisions = Math.min(200, Math.max(4, Math.round(size / step)));
    const g = new THREE.GridHelper(divisions * step, divisions, "#27485a", "#16212c");
    g.rotation.x = Math.PI / 2; // GridHelper nasce no plano XZ; nosso "para cima" é +Z
    g.position.set(this.frame.center.x, this.frame.center.y, box.min.z - this.frame.radius * 0.02);
    const m = g.material as THREE.LineBasicMaterial;
    m.transparent = true;
    m.opacity = 0.55;
    m.depthWrite = false;
    g.visible = this.gridOn;
    this.grid = g;
    this.scene.add(g);
  }
  /** a luz principal passa a cobrir exatamente a montagem, e o chão recebe a sombra dela (apoio visual, sem desenhar piso) */
  private buildStage(box: THREE.Box3) {
    const r = this.frame.radius;
    const c = this.frame.center;
    this.key.target.position.copy(c);
    this.key.position.copy(c).add(new THREE.Vector3(1, -1.5, 2).normalize().multiplyScalar(r * 4));
    const cam = this.key.shadow.camera;
    cam.left = cam.bottom = -r * 1.6;
    cam.right = cam.top = r * 1.6;
    cam.near = r * 0.5;
    cam.far = r * 9;
    cam.updateProjectionMatrix();
    this.key.target.updateMatrixWorld();
    if (this.floor) {
      this.scene.remove(this.floor);
      this.floor.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (!mesh.isMesh) return;
        mesh.geometry.dispose();
        const mat = mesh.material as THREE.MeshBasicMaterial;
        mat.map?.dispose();
        mat.dispose();
      });
    }
    const stage = new THREE.Group();
    // poça de luz: um degradê radial mais claro que o fundo, para a sombra aparecer sobre algo
    const pool = document.createElement("canvas");
    pool.width = pool.height = 256;
    const ctx = pool.getContext("2d");
    if (ctx) {
      const g = ctx.createRadialGradient(128, 128, 0, 128, 128, 128);
      g.addColorStop(0, "rgba(120,150,185,0.50)");
      g.addColorStop(0.45, "rgba(90,115,150,0.26)");
      g.addColorStop(1, "rgba(60,80,110,0)");
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, 256, 256);
    }
    const tex = new THREE.CanvasTexture(pool);
    tex.colorSpace = THREE.SRGBColorSpace;
    const lit = new THREE.Mesh(
      new THREE.PlaneGeometry(r * 7, r * 7),
      new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, toneMapped: false }),
    );
    lit.position.set(c.x, c.y, box.min.z - r * 0.025);
    lit.renderOrder = -2;
    const shade = new THREE.Mesh(new THREE.PlaneGeometry(r * 8, r * 8), new THREE.ShadowMaterial({ color: "#000000", opacity: 0.55 }));
    shade.position.set(c.x, c.y, box.min.z - r * 0.02);
    shade.receiveShadow = true;
    shade.renderOrder = -1;
    stage.add(lit, shade);
    stage.visible = this.mode !== "wireframe";
    this.floor = stage;
    this.scene.add(stage);
  }
  setGrid(on: boolean) {
    this.gridOn = on;
    if (this.grid) this.grid.visible = on;
  }
  /**
   * Faixas do viewport cobertas por painéis flutuantes (legenda do tour, barras da vitrine). O ponto principal da
   * projeção é deslocado para o centro da área livre e o enquadramento passa a caber nela.
   */
  setViewInsets(insets: { top?: number; bottom?: number }, immediate = false) {
    this.insets = { top: Math.max(0, insets.top ?? 0), bottom: Math.max(0, insets.bottom ?? 0) };
    if (immediate || this.reducedMotion) {
      this.insetNow = { ...this.insets };
      this.resize();
    }
    if (this.auto) this.fit(immediate);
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
    this.ghosted.clear();
    this.focusId = null;
    this.focusActive = false;
    this.auto = true;
    this.camTween = null;
  }

  /* ------------------------------------------------------------------ controles públicos */
  setExplode(e: number, immediate = false) {
    const prev = this.explodeTarget;
    this.explodeTarget = Math.min(1, Math.max(0, e));
    if (immediate || this.reducedMotion) this.explodeValue = this.explodeTarget;
    if (prev === this.explodeTarget) return;
    // a montagem muda de tamanho e a peça em foco muda de lugar: a câmera vai junto, para onde elas estarão
    if (this.focusId && this.focusActive) this.focus(this.focusId);
    else if (this.auto) this.fit(immediate);
    else this.reghost(this.camera.position, this.explodeTarget);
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
    for (const p of this.parts.values()) {
      if (!p.material) continue;
      p.material.clippingPlanes = planes;
      p.material.clipShadows = true; // a sombra também é cortada, senão o corte projeta a peça inteira
    }
  }
  select(id: string | null, emit = false) {
    this.selected = id && this.parts.has(id) ? id : null;
    const hadGhost = this.ghosted.size > 0;
    if (!this.selected) {
      this.focusId = null;
      this.ghosted.clear();
    } else {
      // com o corte automático ativo, a revelação passa para a nova seleção (a câmera não se move)
      if (this.focusId && this.focusId !== this.selected) this.focusId = this.selected;
      this.ghosted.delete(this.selected);
    }
    if (hadGhost) this.applyMode();
    else this.applyHighlight();
    // Seleção limpa depois de um voo de foco: volta ao enquadramento da montagem. Sem isso a câmera ficava colada
    // numa peça que acabou de voltar a ser opaca, e o viewport inteiro virava uma superfície cinza.
    if (!this.selected && this.focusActive) this.fit();
    if (emit) this.events.onSelect?.(this.selected);
  }
  /** Zoom pela roda do mouse / pinça. Desligado, a roda volta a rolar a página (vitrines embutidas). */
  setZoomEnabled(on: boolean) {
    this.controls.enableZoom = on;
  }
  /** Rotação lenta da câmera (vitrine). Desligada sob prefers-reduced-motion. */
  setAutoRotate(on: boolean, speed = 0.6) {
    this.controls.autoRotate = on && !this.reducedMotion;
    this.controls.autoRotateSpeed = speed;
  }
  getSelected() {
    return this.selected;
  }
  /** isola um conjunto de componentes (com seus descendentes); null mostra tudo */
  isolate(ids: string[] | null) {
    const before = this.isolated;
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
    const now = this.isolated;
    const same = before === now || (!!before && !!now && before.size === now.size && [...before].every((x) => now.has(x)));
    this.applyMode();
    // isolar é pedir "mostre só isto": enquadra o que ficou visível (e refaz o corte da peça revelada)
    if (!same) this.fit();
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
  getScene() {
    return this.data;
  }
  getCameraKind(): CameraKind {
    return this.camera === this.persp ? "perspective" : "orthographic";
  }
  setView(preset: ViewPreset, immediate = false) {
    // "topo" olha de cima com +X para a direita; os demais mantêm +Z para cima
    const dir =
      preset === "iso" ? new THREE.Vector3(1, -1, 0.82) : preset === "front" ? new THREE.Vector3(0, -1, 0.0001) : preset === "top" ? new THREE.Vector3(0, -0.0001, 1) : new THREE.Vector3(1, 0, 0.0001);
    this.fit(immediate, dir.normalize());
  }

  /* ------------------------------------------------------------------ enquadramento */
  /** Enquadra o que está visível, na pose de explodida alvo, preservando a direção de visada (ou usando `dir`). */
  fit(immediate = false, dir?: THREE.Vector3) {
    const box = this.stateBox(this.explodeTarget);
    if (box.isEmpty()) return;
    const d = dir ?? this.viewDir();
    const target = box.getCenter(new THREE.Vector3());
    const dist = this.fitDistance(box, d, 1.12);
    const to = target.clone().addScaledVector(d, dist);
    this.auto = true;
    this.focusActive = false;
    this.fitRef.dist = dist;
    this.fitRef.target.copy(target);
    // a revelação só sobrevive ao reenquadramento se for da peça selecionada
    if (this.focusId && this.focusId !== this.selected) this.focusId = null;
    if (this.focusId) this.reghost(to, this.explodeTarget);
    else if (this.ghosted.size) {
      this.ghosted.clear();
      this.applyMode();
    }
    this.flyTo(to, target, immediate);
  }
  /**
   * Voa até o componente mantendo a direção de visada (preserva a orientação espacial) e torna translúcido o que
   * estiver entre a câmera e ele. Sem isso, focar uma peça interna (um pistão) levava a câmera para dentro do bloco.
   */
  focus(id: string) {
    const dir = this.viewDir();
    // piso de distância: uma peça minúscula (um resistor numa placa) não pode perder todo o contexto ao redor
    const whole = this.stateBox(this.explodeTarget);
    const floor = whole.isEmpty() ? 0 : this.fitDistance(whole, dir, 1) * 0.28;
    const m = this.measure(id, this.explodeTarget);
    if (!m) return;
    this.focusId = id;
    const to = m.c.clone().addScaledVector(dir, Math.max(this.fitDistance(m.box, dir, 2.3), floor));
    this.ghosted = this.findOccluders(id, to, m.box);
    this.applyMode();
    this.auto = false;
    this.focusActive = true;
    this.flyTo(to, m.c);
  }
  /** Direção alvo→câmera. Durante um voo vale a do destino, para que voos encadeados não congelem no meio do caminho. */
  private viewDir(): THREE.Vector3 {
    const tw = this.camTween;
    const d = tw ? tw.to.clone().sub(tw.tTo) : this.camera.position.clone().sub(this.controls.target);
    if (d.lengthSq() < 1e-12) d.set(1, -1, 0.82);
    return d.normalize();
  }
  private flyTo(to: THREE.Vector3, target: THREE.Vector3, immediate = false) {
    if (immediate || this.reducedMotion) {
      this.camera.position.copy(to);
      this.controls.target.copy(target);
      this.camTween = null;
      this.resize();
    } else this.camTween = { from: this.camera.position.clone(), to, tFrom: this.controls.target.clone(), tTo: target.clone(), t: 0, dur: 0.6 };
  }
  /**
   * Menor distância, ao longo de `dir`, em que a caixa inteira cabe na área livre do viewport. Projeta os 8 cantos
   * na base da câmera (direita, cima, profundidade): um canto a profundidade z só cabe se D ≥ z + |y|/tan(fov/2).
   * É bem mais justo que a esfera envolvente, que desperdiça tela em montagens alongadas.
   */
  private fitDistance(box: THREE.Box3, dir: THREE.Vector3, margin: number): number {
    const w = this.canvas.clientWidth || 1, h = this.canvas.clientHeight || 1;
    const free = Math.max(h * 0.3, h - this.insets.top - this.insets.bottom);
    const t = Math.tan((this.persp.fov * DEG) / 2);
    const tanV = t * (free / h), tanH = t * (w / h);
    const right = new THREE.Vector3().crossVectors(this.camera.up, dir);
    if (right.lengthSq() < 1e-12) right.set(1, 0, 0);
    right.normalize();
    const up = new THREE.Vector3().crossVectors(dir, right);
    const c = box.getCenter(new THREE.Vector3());
    const v = new THREE.Vector3();
    let d = 0;
    for (let i = 0; i < 8; i++) {
      v.set(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z).sub(c);
      const z = v.dot(dir);
      d = Math.max(d, z + Math.abs(v.dot(up)) / tanV, z + Math.abs(v.dot(right)) / tanH);
    }
    return Math.max(d * margin, 1e-3);
  }
  /** Aplica a pose de explodida `e` sem animação. O laço de renderização repõe a pose real antes de desenhar. */
  private applyPose(e: number) {
    for (const p of this.parts.values()) {
      p.node.position.copy(p.rest);
      if (p.explode) p.node.position.addScaledVector(p.explode.offset, stageFactor(e, p.explode.order, this.stages));
    }
    this.root.updateMatrixWorld(true);
  }
  /** Caixa das peças visíveis na pose de explodida `e`. */
  private stateBox(e: number): THREE.Box3 {
    this.applyPose(e);
    const box = new THREE.Box3();
    for (const p of this.parts.values()) if (p.mesh && p.mesh.visible) box.expandByObject(p.mesh);
    return box;
  }
  /** Caixa e centro de um componente (com seus descendentes) na pose de explodida `e`. */
  private measure(id: string, e: number): { c: THREE.Vector3; box: THREE.Box3 } | null {
    const part = this.parts.get(id);
    if (!part) return null;
    this.applyPose(e);
    const box = new THREE.Box3().setFromObject(part.node);
    if (box.isEmpty()) return null;
    return { c: box.getCenter(new THREE.Vector3()), box };
  }
  /** Refaz o corte automático da peça revelada, vista de `from`, na pose `e`. */
  private reghost(from: THREE.Vector3 = this.camera.position, e = this.explodeValue) {
    if (!this.focusId) return;
    const m = this.measure(this.focusId, e);
    if (!m) return;
    const next = this.findOccluders(this.focusId, from, m.box);
    if (next.size === this.ghosted.size && [...next].every((x) => this.ghosted.has(x))) return;
    this.ghosted = next;
    this.applyMode();
  }
  /** Peças atravessadas por raios da câmera até o alvo (centro + 6 pontos internos da caixa), na pose já aplicada. */
  private findOccluders(id: string, from: THREE.Vector3, box: THREE.Box3): Set<string> {
    const out = new Set<string>();
    const meshes: THREE.Object3D[] = [];
    for (const p of this.parts.values()) if (p.mesh && p.mesh.visible && !p.material?.userData.isEnergy) meshes.push(p.mesh);
    const c = box.getCenter(new THREE.Vector3());
    const h = box.getSize(new THREE.Vector3()).multiplyScalar(0.3);
    const samples = [[0, 0, 0], [1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]].map(
      ([x, y, z]) => new THREE.Vector3(c.x + x! * h.x, c.y + y! * h.y, c.z + z! * h.z),
    );
    const ray = new THREE.Raycaster();
    for (const sample of samples) {
      const dir = sample.clone().sub(from);
      const dist = dir.length();
      if (dist < 1e-6) continue;
      ray.set(from, dir.normalize());
      ray.far = dist;
      for (const hit of ray.intersectObjects(meshes, false)) {
        const cid = hit.object.userData.componentId as string | undefined;
        if (!cid) continue;
        if (cid === id || this.isDescendant(cid, id)) break; // chegou no alvo: o resto está atrás dele
        out.add(cid);
      }
    }
    return out;
  }
  /** Ao pegar a câmera durante um voo, o voo termina no destino: o usuário assume a partir da pose pedida. */
  private onOrbitStart = () => {
    const tw = this.camTween;
    if (!tw) return;
    this.camera.position.copy(tw.to);
    this.controls.target.copy(tw.tTo);
    this.camTween = null;
  };
  /** Ao soltar: zoom ou pan encerram o enquadramento automático (girar não); e o corte automático é refeito para o novo ponto de vista. */
  private onOrbitEnd = () => {
    if (this.camTween) return;
    if (this.auto) {
      const d = this.camera.position.distanceTo(this.controls.target);
      if (Math.abs(d - this.fitRef.dist) > this.fitRef.dist * 0.02 || this.controls.target.distanceTo(this.fitRef.target) > this.fitRef.dist * 0.01) this.auto = false;
    }
    this.reghost();
  };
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
    this.composer?.setPixelRatio(this.renderer.getPixelRatio());
    this.composer?.setSize(w, h);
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
    // Janela deslocada dy px para baixo dentro da vista cheia: o conteúdo sobe dy e o alvo cai no centro da área livre.
    const dy = (this.insetNow.bottom - this.insetNow.top) / 2;
    for (const cam of [this.persp, this.ortho]) {
      if (Math.abs(dy) < 0.5) cam.clearViewOffset();
      else cam.setViewOffset(w, h, 0, dy, w, h);
    }
  }
  /** liga ou desliga a oclusão ambiente (custa GPU; o modo sólido a usa quando as peças são opacas) */
  setAmbientOcclusion(on: boolean) {
    this.aoOn = on;
  }
  /** plano de corte da câmera ajustado à cena: o buffer de profundidade fica preciso, o que a oclusão ambiente exige */
  private fitDepthRange() {
    const d = this.camera.position.distanceTo(this.controls.target);
    const r = this.frame.radius;
    const near = Math.max(d - r * 3, r * 0.02, 1e-3);
    const far = d + r * 6;
    if (Math.abs(this.camera.near - near) > near * 0.02 || Math.abs(this.camera.far - far) > far * 0.02) {
      this.camera.near = near;
      this.camera.far = far;
      this.camera.updateProjectionMatrix();
    }
  }
  private renderFrame() {
    this.fitDepthRange();
    if (!(this.aoOn && this.aoEligible && this.mode === "solid" && !this.section.enabled)) {
      this.renderer.render(this.scene, this.camera);
      return;
    }
    if (!this.composer) {
      const size = this.renderer.getSize(new THREE.Vector2());
      const target = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, samples: 4 });
      const c = new EffectComposer(this.renderer, target);
      c.setPixelRatio(this.renderer.getPixelRatio());
      c.setSize(size.x, size.y);
      this.renderPass = new RenderPass(this.scene, this.camera);
      this.aoPass = new GTAOPass(this.scene, this.camera, size.x, size.y);
      this.aoPass.output = GTAOPass.OUTPUT.Default;
      this.aoPass.blendIntensity = 0.9;
      this.aoPass.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 4, radiusExponent: 1, rings: 2, samples: 16 });
      c.addPass(this.renderPass);
      c.addPass(this.aoPass);
      c.addPass(new OutputPass());
      this.composer = c;
    }
    this.renderPass!.camera = this.camera;
    this.aoPass!.camera = this.camera;
    this.aoPass!.updateGtaoMaterial({
      radius: this.frame.radius * 0.1,
      distanceExponent: 1,
      thickness: 1,
      scale: 1,
      samples: 16,
      distanceFallOff: 1,
      screenSpaceRadius: false,
    });
    this.composer.render();
  }
  snapshot(): string {
    this.renderFrame();
    return this.canvas.toDataURL("image/png");
  }
  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    this.canvas.removeEventListener("pointermove", this.onPointerMove);
    this.canvas.removeEventListener("pointerdown", this.onPointerDown);
    this.canvas.removeEventListener("pointerup", this.onPointerUp);
    this.controls.removeEventListener("start", this.onOrbitStart);
    this.controls.removeEventListener("end", this.onOrbitEnd);
    this.controls.dispose();
    this.clear();
    this.aoPass?.dispose();
    this.composer?.dispose();
    this.renderer.dispose();
  }

  /* ------------------------------------------------------------------ aparência */
  private applyMode() {
    let eligible = this.ghosted.size === 0;
    for (const p of this.parts.values()) {
      const visible = !this.isolated || this.isolated.has(p.id);
      p.node.visible = true;
      if (!p.mesh || !p.material) continue;
      p.mesh.visible = visible;
      const m = p.material;
      m.wireframe = this.mode === "wireframe";
      const baseOpacity = m.userData.baseOpacity ?? (m.userData.baseOpacity = m.opacity);
      const baseTransparent = m.userData.baseTransparent ?? (m.userData.baseTransparent = m.transparent);
      const ghost = this.ghosted.has(p.id);
      if (visible && baseTransparent && baseOpacity < 1) eligible = false;
      if (this.mode === "xray") {
        m.transparent = true;
        m.opacity = 0.16;
        m.depthWrite = false;
      } else if (ghost) {
        m.transparent = true;
        m.opacity = 0.07;
        m.depthWrite = false;
      } else {
        m.transparent = baseTransparent;
        m.opacity = baseOpacity;
        m.depthWrite = true;
      }
      m.flatShading = this.mode === "technical";
      m.needsUpdate = true;
      if (p.edges) {
        p.edges.visible = this.mode === "xray" || this.mode === "technical" || ghost;
        (p.edges.material as THREE.LineBasicMaterial).opacity = ghost && this.mode !== "xray" ? 0.32 : 0.85;
      }
    }
    this.aoEligible = eligible;
    if (this.grid) this.grid.visible = this.gridOn && this.mode !== "wireframe";
    if (this.floor) this.floor.visible = this.mode !== "wireframe";
    const key = [...this.ghosted].sort().join("|");
    if (key !== this.ghostKey) {
      this.ghostKey = key;
      this.events.onGhost?.([...this.ghosted]);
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
        m.color.copy(p.baseColor).multiplyScalar(0.72);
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
    for (const p of this.parts.values()) if (p.mesh && p.mesh.visible && !this.ghosted.has(p.id)) meshes.push(p.mesh);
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
    // faixas cobertas por painéis: o deslocamento da projeção acompanha o voo da câmera, sem salto
    const di = Math.abs(this.insets.top - this.insetNow.top) + Math.abs(this.insets.bottom - this.insetNow.bottom);
    if (di > 0) {
      const ki = di < 0.5 || this.reducedMotion ? 1 : k;
      this.insetNow.top += (this.insets.top - this.insetNow.top) * ki;
      this.insetNow.bottom += (this.insets.bottom - this.insetNow.bottom) * ki;
      this.resize();
    }
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    if (w !== this.lastSize.w || h !== this.lastSize.h) {
      this.lastSize = { w, h };
      this.resize();
      if (this.auto && !this.camTween) this.fit(true); // a proporção mudou: o que cabia pode não caber mais
    }
    this.renderFrame();

    this.fpsAcc.frames++;
    this.fpsAcc.time += dt;
    if (this.fpsAcc.time >= 0.5) {
      this.fpsAcc.fps = this.fpsAcc.frames / this.fpsAcc.time;
      this.fpsAcc.frames = 0;
      this.fpsAcc.time = 0;
    }
    this.events.onFrame?.({ fps: this.fpsAcc.fps, phase: this.phase, explode: this.explodeValue });
  };
}
