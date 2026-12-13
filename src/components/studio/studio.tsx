"use client";
/**
 * Technatomy Studio: viewport 3D + hierarquia + inspetor + linha do tempo + assistente de IA.
 * O motor (src/engine) é imperativo; este componente só espelha o estado necessário para a interface.
 */
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Box, ScanEye, Grid3x3, PencilRuler, Play, Pause, Rotate3d, Focus, Eye, EyeOff, ChevronRight, ChevronDown,
  Camera, Scissors, Search, Sparkles, Info, Layers, BookMarked, Loader2, CircleAlert, CircleCheck, Download,
  Route, X, ChevronLeft, FolderCog, Grid2x2,
} from "lucide-react";
import { TechnatomyViewer, type RenderMode, type ViewPreset, type SectionAxis } from "@/engine/viewer";
import type { TechnatomyScene, Component } from "@/scene/schema";
import { parseSceneOrThrow } from "@/scene/validate";
import { CATEGORY_LABEL, DOMAIN_LABEL, NATURE_LABEL, REPRESENTATION_LABEL } from "@/lib/catalog";
import { api } from "@/components/api";
import type { GenerationOptions } from "@/server/ai/options";
import { ProjectPanel } from "./project-panel";

export interface StudioProps {
  scene: TechnatomyScene | null;
  project?: { id: string; title: string; mine: boolean } | null;
  canGenerate: boolean;
  signedIn: boolean;
  /** Perfis de geração e limite de tempo do ambiente; só vem para quem pode gerar neste projeto. */
  generation?: GenerationOptions | null;
  focusId?: string | null;
}

const MODES: { id: RenderMode; label: string; icon: typeof Box }[] = [
  { id: "solid", label: "Sólido", icon: Box },
  { id: "xray", label: "Raio-X", icon: ScanEye },
  { id: "wireframe", label: "Arame", icon: Grid3x3 },
  { id: "technical", label: "Técnico", icon: PencilRuler },
];
type PanelTab = "tree" | "inspect" | "scene" | "ai" | "project";
/** a partir desta largura o Studio usa três colunas; abaixo dela, o layout empilhado */
const WIDE = "(min-width: 1024px)";
const VIEWS: { id: ViewPreset; label: string }[] = [
  { id: "iso", label: "Iso" }, { id: "front", label: "Frente" }, { id: "top", label: "Topo" }, { id: "right", label: "Direita" },
];

export function Studio({ scene: initialScene, project, canGenerate, signedIn, generation, focusId }: StudioProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const viewerRef = useRef<TechnatomyViewer | null>(null);
  const [scene, setScene] = useState<TechnatomyScene | null>(initialScene);
  const [ready, setReady] = useState(false);
  const [mode, setMode] = useState<RenderMode>("solid");
  const [explode, setExplode] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [phase, setPhase] = useState(0);
  const [speed, setSpeed] = useState(1);
  const [animId, setAnimId] = useState<string | null>(initialScene?.animations[0]?.id ?? null);
  const [selected, setSelected] = useState<string | null>(null);
  const [hovered, setHovered] = useState<string | null>(null);
  const [isolated, setIsolated] = useState<string | null>(null);
  const [section, setSection] = useState<{ on: boolean; axis: SectionAxis; offset: number }>({ on: false, axis: "x", offset: 0 });
  const [ortho, setOrtho] = useState(false);
  const [fps, setFps] = useState(0);
  const [tab, setTab] = useState<PanelTab>(project && !initialScene ? "ai" : "inspect");
  const [ghost, setGhost] = useState<string[]>([]);
  const [grid, setGrid] = useState(true);
  const [title, setTitle] = useState(project?.title ?? null);
  const [tour, setTour] = useState<{ step: number; auto: boolean } | null>(null);
  const tourPanel = useRef<HTMLDivElement>(null);
  const scrubbing = useRef(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const headerRef = useRef<HTMLElement>(null);
  const footerRef = useRef<HTMLElement>(null);

  // Layout empilhado (telas estreitas): a página do Studio rola, o viewport fica preso no topo e a hierarquia vira a aba "Peças".
  useEffect(() => {
    // essa aba só existe no layout empilhado; ao alargar a janela, volta para o inspetor
    const mq = window.matchMedia(WIDE);
    const fix = () => { if (mq.matches) setTab((t) => (t === "tree" ? "inspect" : t)); };
    mq.addEventListener("change", fix);
    return () => mq.removeEventListener("change", fix);
  }, []);
  useEffect(() => {
    // ao trocar de aba depois de rolar uma lista longa, o começo do novo painel precisa estar à vista
    const root = rootRef.current;
    if (!root || window.matchMedia(WIDE).matches) return;
    const top = (headerRef.current?.offsetHeight ?? 0) + (footerRef.current?.offsetHeight ?? 0);
    if (root.scrollTop > top) root.scrollTop = top;
  }, [tab]);

  // ciclo de vida do motor
  useEffect(() => {
    const v = new TechnatomyViewer(canvasRef.current!, {
      onSelect: (id) => { setSelected(id); if (id) setTab("inspect"); },
      onHover: (id) => setHovered(id),
      onGhost: (ids) => setGhost(ids),
      onFrame: (f) => {
        setFps(Math.round(f.fps));
        if (!scrubbing.current) setPhase(f.phase);
      },
    });
    viewerRef.current = v;
    return () => { v.dispose(); viewerRef.current = null; };
  }, []);

  useEffect(() => {
    const v = viewerRef.current;
    if (!v || !scene) return;
    setReady(false);
    // cede um quadro para o indicador de carregamento aparecer antes da construção síncrona da geometria
    const t = requestAnimationFrame(() => {
      v.load(scene);
      setReady(true);
      setAnimId(scene.animations[0]?.id ?? null);
      setExplode(0); setPlaying(false); setIsolated(null); setTour(null);
      if (focusId && scene.components.some((c) => c.id === focusId)) { v.select(focusId); v.focus(focusId); setSelected(focusId); }
      else setSelected(null);
    });
    return () => cancelAnimationFrame(t);
  }, [scene, focusId]);

  const byId = useMemo(() => new Map((scene?.components ?? []).map((c) => [c.id, c])), [scene]);
  const sel = selected ? byId.get(selected) ?? null : null;
  const anim = scene?.animations.find((a) => a.id === animId) ?? null;

  const select = useCallback((id: string | null, focus = false) => {
    const v = viewerRef.current; if (!v) return;
    // peça fora do conjunto isolado: mostra tudo antes, senão a câmera voaria até algo invisível
    if (id && isolated && scene && id !== isolated && !descendants(scene.components, isolated).includes(id)) { v.isolate(null); setIsolated(null); }
    v.select(id); setSelected(id);
    if (id && focus) v.focus(id);
    if (id) setTab("inspect");
  }, [scene, isolated]);
  const selectAndFocus = useCallback((id: string) => select(id, true), [select]);
  /** isolar enquadra sozinho o que ficou visível (o motor reenquadra quando a isolação muda) */
  const doIsolate = useCallback((id: string | null) => {
    const v = viewerRef.current; if (!v || !scene) return;
    v.isolate(id ? [id] : null); setIsolated(id);
  }, [scene]);
  const togglePlay = () => { const v = viewerRef.current; if (!v || !anim) return; v.play(!playing); setPlaying(!playing); };
  const changeExplode = (x: number) => { setExplode(x); viewerRef.current?.setExplode(x); };
  const changeMode = (m: RenderMode) => { setMode(m); viewerRef.current?.setMode(m); };
  const changeSection = (s: typeof section) => { setSection(s); viewerRef.current?.setSection(s.axis, s.offset, s.on); };

  /* tour guiado: cada passo da sequência do TSF vira uma ação no motor + legenda */
  const seq = scene?.sequences[0] ?? null;
  const applyStep = useCallback((i: number) => {
    const v = viewerRef.current; const st = seq?.steps[i];
    if (!v || !st) return;
    const first = st.targets[0] ?? null;
    const showAll = () => { v.isolate(null); setIsolated(null); };
    switch (st.action) {
      case "assemble": showAll(); v.setExplode(0); setExplode(0); break;
      case "explode": showAll(); v.setExplode(1); setExplode(1); break;
      case "isolate": if (first) { v.isolate(st.targets); setIsolated(first); } break;
      case "highlight": if (first) { v.select(first); setSelected(first); v.focus(first); } break;
      case "play": showAll(); v.setView("iso"); v.play(true); setPlaying(true); break;
      case "section": v.setSection("x", 0, true); setSection({ on: true, axis: "x", offset: 0 }); break;
      case "reset":
        showAll(); v.select(null); setSelected(null); v.setExplode(0); setExplode(0); v.play(false); setPlaying(false);
        v.setSection("x", 0, false); setSection({ on: false, axis: "x", offset: 0 }); v.setView("iso");
        break;
    }
  }, [seq]);
  const goStep = useCallback((i: number, auto?: boolean) => {
    if (!seq || i < 0 || i >= seq.steps.length) return;
    applyStep(i);
    setTour((t) => ({ step: i, auto: auto ?? t?.auto ?? false }));
  }, [seq, applyStep]);
  const startTour = () => {
    // o tour assume a câmera: limpa a seleção e volta ao enquadramento automático, que acompanha cada passo
    const v = viewerRef.current; if (!v) return;
    v.select(null); setSelected(null); v.fit();
    goStep(0, !window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  };
  // a legenda do tour flutua sobre o viewport: o motor enquadra o modelo na área que sobra acima dela
  const tourOpen = tour !== null, tourStep = tour?.step ?? -1;
  useEffect(() => {
    const v = viewerRef.current; if (!v) return;
    v.setViewInsets({ bottom: tourOpen && tourPanel.current ? tourPanel.current.offsetHeight + 28 : 0 });
  }, [tourOpen, tourStep]);
  useEffect(() => {
    if (!tour?.auto || !seq || tour.step >= seq.steps.length - 1) return;
    const t = setTimeout(() => goStep(tour.step + 1), seq.steps[tour.step]!.holdSeconds * 1000);
    return () => clearTimeout(t);
  }, [tour, seq, goStep]);

  // atalhos de teclado (fora de campos de texto)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (el.closest("input, textarea, select, [contenteditable]")) return;
      if (e.key === " ") { e.preventDefault(); togglePlay(); }
      else if (e.key === "e" || e.key === "E") changeExplode(explode > 0.5 ? 0 : 1);
      else if ((e.key === "f" || e.key === "F") && selected) viewerRef.current?.focus(selected);
      else if (e.key === "Escape") { select(null); doIsolate(null); }
      else if (e.key >= "1" && e.key <= "4") changeMode(MODES[+e.key - 1]!.id);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const snapshot = () => {
    const url = viewerRef.current?.snapshot(); if (!url) return;
    const a = document.createElement("a"); a.href = url; a.download = `${scene?.id ?? "technatomy"}.png`; a.click();
  };
  const panelTabs: readonly (readonly [Exclude<PanelTab, "tree">, string, typeof Box])[] = [
    ["inspect", "Inspetor", Info], ["scene", "Cena", Layers], ["ai", "Assistente", Sparkles],
    ...(project?.mine ? [["project", "Projeto", FolderCog] as const] : []),
  ];

  return (
    <div ref={rootRef} className="flex h-full flex-col overflow-y-auto bg-[var(--tn-bg)] lg:grid lg:grid-cols-[240px_minmax(0,1fr)_300px] lg:grid-rows-[48px_minmax(0,1fr)_auto] lg:overflow-hidden xl:grid-cols-[280px_minmax(0,1fr)_340px]">
      {/* barra superior */}
      <header ref={headerRef} className="order-1 flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-b border-[var(--tn-border)] bg-[var(--tn-surface-1)] px-3 py-2 lg:order-none lg:col-span-3 lg:flex-nowrap lg:px-4 lg:py-0">
        <div className="order-1 min-w-0 flex-1 lg:order-none">
          <p className="truncate text-sm font-semibold">{title ?? scene?.title ?? "Cena vazia"}</p>
          {scene && <p className="truncate text-xs text-[var(--tn-text-subtle)]">{DOMAIN_LABEL[scene.domain]} · {REPRESENTATION_LABEL[scene.representation]} · TSF {scene.tsf}</p>}
        </div>
        {/* em telas estreitas as ferramentas ocupam uma segunda linha que rola na horizontal */}
        <div className="order-3 -mx-3 flex w-[calc(100%+1.5rem)] items-center gap-3 overflow-x-auto px-3 pb-1 lg:contents">
        <Segmented label="Modo de renderização" value={mode} onChange={changeMode} options={MODES.map((m) => ({ value: m.id, label: m.label, icon: m.icon }))} />
        <div className="h-6 w-px shrink-0 bg-[var(--tn-border)]" />
        <Segmented label="Vista" value={null} onChange={(v) => viewerRef.current?.setView(v)} options={VIEWS.map((v) => ({ value: v.id, label: v.label }))} />
        <IconButton label={ortho ? "Câmera ortográfica (clique para perspectiva)" : "Câmera em perspectiva (clique para ortográfica)"} pressed={ortho}
          onClick={() => { const o = !ortho; setOrtho(o); viewerRef.current?.setCameraKind(o ? "orthographic" : "perspective"); }}>
          <Rotate3d size={16} /><span className="text-xs">{ortho ? "Orto" : "Persp"}</span>
        </IconButton>
        <IconButton label={grid ? "Ocultar grade de chão" : "Mostrar grade de chão"} pressed={grid} onClick={() => { const g = !grid; setGrid(g); viewerRef.current?.setGrid(g); }}><Grid2x2 size={16} /></IconButton>
        <IconButton label="Salvar imagem do viewport (PNG)" onClick={snapshot}><Camera size={16} /></IconButton>
        </div>
        {seq && (
          <button onClick={startTour} className="order-2 flex shrink-0 items-center gap-1.5 rounded-md bg-[var(--tn-accent)] px-3 py-1.5 text-xs font-semibold text-[var(--tn-on-accent)] lg:order-none">
            <Route size={14} />Tour guiado
          </button>
        )}
      </header>

      {/* hierarquia */}
      <aside id="studio-tree" aria-label="Hierarquia de componentes" className={`order-5 ${tab === "tree" ? "flex" : "hidden"} flex-col border-[var(--tn-border)] bg-[var(--tn-surface-1)] lg:order-none lg:row-span-2 lg:flex lg:min-h-0 lg:border-r`}>
        <Hierarchy scene={scene} selected={selected} hovered={hovered} isolated={isolated} onSelect={selectAndFocus} onIsolate={doIsolate} />
      </aside>

      {/* viewport */}
      <section aria-label="Viewport 3D" className="sticky top-0 z-10 order-2 h-[max(45svh,240px)] shrink-0 border-b border-[var(--tn-border)] bg-[var(--tn-bg)] lg:relative lg:top-auto lg:z-auto lg:order-none lg:h-auto lg:min-h-0 lg:border-b-0">
        <canvas ref={canvasRef} className="block h-full w-full touch-none" data-testid="viewport" />
        {!scene && (
          <div className="absolute inset-0 flex items-center justify-center">
            <div className="tn-glass max-w-sm rounded-[10px] border border-[var(--tn-border)] p-6 text-center">
              <Sparkles className="mx-auto text-[var(--tn-accent)]" />
              <p className="mt-3 font-semibold">Projeto sem cena ainda</p>
              <p className="mt-1 text-sm text-[var(--tn-text-muted)]">Descreva o objeto na aba Assistente. A cena gerada é validada pelo schema TSF antes de aparecer aqui.</p>
            </div>
          </div>
        )}
        {scene && !ready && (
          <div role="status" className="absolute inset-0 flex items-center justify-center bg-[var(--tn-bg)]/70">
            <span className="flex items-center gap-2 text-sm"><Loader2 className="animate-spin motion-reduce:animate-none" size={16} /> Construindo {scene.components.length} componentes…</span>
          </div>
        )}
        {hovered && hovered !== selected && byId.get(hovered) && (
          <div className="tn-glass pointer-events-none absolute left-3 top-3 rounded-md border border-[var(--tn-border)] px-2.5 py-1.5 text-xs">
            {byId.get(hovered)!.name} <span className="text-[var(--tn-text-subtle)]">· {CATEGORY_LABEL[byId.get(hovered)!.category]}</span>
          </div>
        )}
        {!tour && <div className="pointer-events-none absolute bottom-3 right-3 rounded bg-[var(--tn-surface-1)]/80 px-2 py-0.5 font-mono text-[11px] text-[var(--tn-text-subtle)]">{fps} fps</div>}
        {ghost.length > 0 && mode !== "xray" && (
          <div className="tn-glass pointer-events-none absolute right-3 top-3 max-w-[260px] rounded-md border border-[var(--tn-border)] px-2.5 py-1.5 text-xs text-[var(--tn-text-muted)]">
            <p role="status">
              <b className="text-[var(--tn-text)]">{ghost.length} {ghost.length === 1 ? "peça translúcida" : "peças translúcidas"}</b> para revelar a seleção
              {ghost.length <= 3 && <>: {ghost.map((g) => byId.get(g)?.name ?? g).join(", ")}</>}.
            </p>
            {/* sem teclado (toque) não existe Esc: o mesmo gesto fica disponível como botão */}
            <button onClick={() => select(null)} className="pointer-events-auto mt-1 font-medium text-[var(--tn-text)] underline underline-offset-2">Restaurar a visão geral <span className="max-lg:hidden">(Esc)</span></button>
          </div>
        )}
        {tour && seq && (
          <div ref={tourPanel} role="region" aria-label={`Tour guiado: ${seq.name}`} className="tn-glass tn-rise absolute bottom-4 left-1/2 w-[min(580px,calc(100%-2rem))] -translate-x-1/2 rounded-[12px] border border-[var(--tn-border)] p-4">
            <div className="flex items-center justify-between gap-3 text-xs text-[var(--tn-text-muted)]">
              <span className="font-semibold uppercase tracking-wider">{seq.name} · passo {tour.step + 1} de {seq.steps.length}</span>
              <button aria-label="Encerrar tour" onClick={() => setTour(null)} className="rounded p-1 hover:text-[var(--tn-text)]"><X size={15} /></button>
            </div>
            <p aria-live="polite" className="mt-2 text-[15px] leading-snug">{seq.steps[tour.step]!.caption}</p>
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs">
              <button onClick={() => goStep(tour.step - 1, false)} disabled={tour.step === 0}
                className="flex items-center gap-1 rounded-md border border-[var(--tn-border-input)] px-2.5 py-1.5 disabled:opacity-40"><ChevronLeft size={13} />Anterior</button>
              <button onClick={() => setTour({ ...tour, auto: !tour.auto })} aria-pressed={tour.auto} disabled={tour.step >= seq.steps.length - 1}
                className="flex items-center gap-1 rounded-md border border-[var(--tn-border-input)] px-2.5 py-1.5 disabled:opacity-40">
                {tour.auto ? <Pause size={13} /> : <Play size={13} />}{tour.auto ? "Pausar avanço" : "Avançar sozinho"}
              </button>
              <ol aria-hidden className="mx-auto hidden gap-1.5 sm:flex">
                {seq.steps.map((_, i) => <li key={i} className={`h-1.5 rounded-full ${i === tour.step ? "w-5 bg-[var(--tn-accent)]" : i < tour.step ? "w-1.5 bg-[var(--tn-text-muted)]" : "w-1.5 bg-[var(--tn-surface-3)]"}`} />)}
              </ol>
              {tour.step < seq.steps.length - 1 ? (
                <button onClick={() => goStep(tour.step + 1, false)} className="flex items-center gap-1 rounded-md bg-[var(--tn-accent)] px-3 py-1.5 font-semibold text-[var(--tn-on-accent)]">Próximo<ChevronRight size={13} /></button>
              ) : (
                <button onClick={() => setTour(null)} className="rounded-md bg-[var(--tn-accent)] px-3 py-1.5 font-semibold text-[var(--tn-on-accent)]">Concluir</button>
              )}
            </div>
          </div>
        )}
        {isolated && (
          <button onClick={() => doIsolate(null)} className="tn-glass absolute left-1/2 top-3 -translate-x-1/2 rounded-full border border-[var(--tn-border-input)] px-3 py-1 text-xs hover:border-[var(--tn-accent)]">
            Isolando “{byId.get(isolated)?.name}” — mostrar tudo (Esc)
          </button>
        )}
      </section>

      {/* abas do layout empilhado: as mesmas do painel direito, mais a árvore de peças */}
      <div role="tablist" aria-label="Painel" className="sticky top-[max(45svh,240px)] z-10 order-4 flex shrink-0 border-b border-[var(--tn-border)] bg-[var(--tn-surface-1)] lg:hidden">
        {([["tree", "Peças"], ...panelTabs.map(([id, label]) => [id, label] as const)] as const).map(([id, label]) => (
          <button key={id} id={`studio-mtab-${id}`} role="tab" aria-selected={tab === id} aria-controls={id === "tree" ? "studio-tree" : `studio-panel-${id}`} onClick={() => setTab(id)}
            className={`min-w-0 flex-1 truncate border-b-2 px-1 py-3 text-xs ${tab === id ? "border-[var(--tn-accent)] font-semibold text-[var(--tn-text)]" : "border-transparent text-[var(--tn-text-muted)]"}`}>
            {label}
          </button>
        ))}
      </div>

      {/* painel direito */}
      <aside aria-label="Painéis de detalhe" className={`order-5 ${tab === "tree" ? "hidden" : "flex"} flex-col border-[var(--tn-border)] bg-[var(--tn-surface-1)] lg:order-none lg:row-span-2 lg:flex lg:min-h-0 lg:border-l`}>
        <div role="tablist" aria-label="Painel" className="hidden border-b border-[var(--tn-border)] lg:flex">
          {panelTabs.map(([id, label, Icon]) => (
            <button key={id} id={`studio-tab-${id}`} role="tab" aria-selected={tab === id} aria-controls={`studio-panel-${id}`} onClick={() => setTab(id)}
              className={`flex flex-1 items-center justify-center gap-1.5 border-b-2 py-2.5 text-xs ${tab === id ? "border-[var(--tn-accent)] font-semibold text-[var(--tn-text)]" : "border-transparent text-[var(--tn-text-muted)] hover:text-[var(--tn-text)]"}`}>
              <Icon size={14} />{label}
            </button>
          ))}
        </div>
        <div role="tabpanel" id={`studio-panel-${tab}`} aria-labelledby={`studio-tab-${tab}`} className="p-4 lg:min-h-0 lg:flex-1 lg:overflow-y-auto">
          {(tab === "inspect" || tab === "tree") && <Inspector component={sel} scene={scene} onSelect={selectAndFocus} onIsolate={doIsolate} isolated={isolated} />}
          {tab === "scene" && <SceneInfo scene={scene} />}
          {/* o assistente e a gestão do projeto guardam estado (texto digitado, geração em andamento): ficam montados, só ocultos */}
          <div hidden={tab !== "ai"}>
            <AiAssistant project={project ?? null} canGenerate={canGenerate} signedIn={signedIn} hasScene={!!scene} generation={generation ?? null} onScene={setScene} />
          </div>
          {project?.mine && <div hidden={tab !== "project"}><ProjectPanel projectId={project.id} onTitle={setTitle} /></div>}
        </div>
      </aside>

      {/* linha do tempo / controles */}
      <footer ref={footerRef} className="order-3 flex shrink-0 flex-wrap items-center gap-x-5 gap-y-2 border-b border-[var(--tn-border)] bg-[var(--tn-surface-1)] px-3 py-2.5 text-xs lg:order-none lg:border-b-0 lg:border-t lg:px-4">
        <div className="flex min-w-0 items-center gap-2 max-lg:order-1 max-lg:flex-1">
          <button onClick={togglePlay} disabled={!anim} aria-label={playing ? "Pausar animação (Espaço)" : "Reproduzir animação (Espaço)"}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--tn-accent)] text-[var(--tn-on-accent)] disabled:opacity-40">
            {playing ? <Pause size={15} /> : <Play size={15} />}
          </button>
          <select aria-label="Animação" value={animId ?? ""} onChange={(e) => { setAnimId(e.target.value || null); viewerRef.current?.setAnimation(e.target.value || null); }}
            className="min-w-0 max-w-[260px] rounded-md border border-[var(--tn-border-input)] bg-[var(--tn-surface-2)] px-2 py-1.5 max-lg:max-w-none max-lg:flex-1">
            {scene?.animations.length ? scene.animations.map((a) => <option key={a.id} value={a.id}>{a.name}</option>) : <option value="">Sem animação</option>}
          </select>
        </div>
        <label className="flex min-w-[220px] flex-1 items-center gap-2 max-lg:order-3 max-lg:basis-full">
          <span className="text-[var(--tn-text-muted)]">Fase</span>
          <input type="range" min={0} max={0.999} step={0.001} value={phase} disabled={!anim} className="tn-range flex-1"
            onPointerDown={() => (scrubbing.current = true)} onPointerUp={() => (scrubbing.current = false)}
            onChange={(e) => { const p = +e.target.value; setPhase(p); viewerRef.current?.setPhase(p); }} />
          <span className="w-10 text-right font-mono tabular-nums">{Math.round(phase * 360)}°</span>
        </label>
        <label className="flex items-center gap-2 max-lg:order-2">
          <span className="text-[var(--tn-text-muted)]">Vel.</span>
          <select value={speed} onChange={(e) => { const s = +e.target.value; setSpeed(s); viewerRef.current?.setSpeed(s); }}
            className="rounded-md border border-[var(--tn-border-input)] bg-[var(--tn-surface-2)] px-1.5 py-1.5">
            {[0.1, 0.25, 0.5, 1, 2].map((s) => <option key={s} value={s}>{s}×</option>)}
          </select>
        </label>
        <label className="flex min-w-[200px] items-center gap-2 max-lg:order-4 max-lg:flex-1">
          <span className="text-[var(--tn-text-muted)]">Explodir<span className="max-lg:hidden"> (E)</span></span>
          <input type="range" min={0} max={1} step={0.01} value={explode} onChange={(e) => changeExplode(+e.target.value)} className="tn-range flex-1" />
          <span className="w-9 text-right font-mono tabular-nums">{Math.round(explode * 100)}%</span>
        </label>
        <div className="flex items-center gap-2 max-lg:order-5">
          <IconButton label="Corte de seção" pressed={section.on} onClick={() => changeSection({ ...section, on: !section.on })}><Scissors size={14} /><span>Corte</span></IconButton>
          {section.on && <>
            <Segmented label="Eixo do corte" value={section.axis} onChange={(a) => changeSection({ ...section, axis: a })} options={(["x", "y", "z"] as SectionAxis[]).map((a) => ({ value: a, label: a.toUpperCase() }))} />
            <input aria-label="Posição do corte" type="range" min={-1} max={1} step={0.01} value={section.offset} onChange={(e) => changeSection({ ...section, offset: +e.target.value })} className="tn-range w-28" />
          </>}
        </div>
      </footer>
    </div>
  );
}

/* ------------------------------------------------------------------ hierarquia */
const Hierarchy = memo(function Hierarchy({ scene, selected, hovered, isolated, onSelect, onIsolate }: {
  scene: TechnatomyScene | null; selected: string | null; hovered: string | null; isolated: string | null;
  onSelect: (id: string) => void; onIsolate: (id: string | null) => void;
}) {
  const [q, setQ] = useState("");
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const children = useMemo(() => {
    const m = new Map<string | null, Component[]>();
    for (const c of scene?.components ?? []) { const k = c.parent ?? null; m.set(k, [...(m.get(k) ?? []), c]); }
    return m;
  }, [scene]);
  const listRef = useRef<HTMLUListElement>(null);
  useEffect(() => {
    if (!selected || !scene) return;
    const parents = new Map(scene.components.map((c) => [c.id, c.parent]));
    setCollapsed((prev) => {
      let cur = parents.get(selected) ?? null, next = prev, guard = 0;
      while (cur && guard++ < 64) { if (next.has(cur)) { if (next === prev) next = new Set(prev); next.delete(cur); } cur = parents.get(cur) ?? null; }
      return next;
    });
    // espera a árvore reabrir antes de rolar
    const t = requestAnimationFrame(() => listRef.current?.querySelector(`[data-node="${CSS.escape(selected)}"]`)?.scrollIntoView({ block: "nearest" }));
    return () => cancelAnimationFrame(t);
  }, [selected, scene]);
  const filtered = q.trim() ? (scene?.components ?? []).filter((c) => (c.name + " " + c.id).toLowerCase().includes(q.trim().toLowerCase())) : null;

  const row = (c: Component, depth: number): React.ReactNode => {
    const kids = children.get(c.id) ?? [];
    const open = !collapsed.has(c.id);
    const isSel = selected === c.id;
    return (
      <li key={c.id}>
        <div data-node={c.id} className={`group flex items-center gap-1 rounded-md pr-1 text-[13px] ${isSel ? "bg-[var(--tn-surface-3)] text-[var(--tn-text)] ring-1 ring-[var(--tn-accent)]" : hovered === c.id ? "bg-[var(--tn-surface-2)]" : "hover:bg-[var(--tn-surface-2)]"}`}
          style={{ paddingLeft: 4 + depth * 14 }}>
          {kids.length ? (
            <button aria-label={open ? `Recolher ${c.name}` : `Expandir ${c.name}`} aria-expanded={open} className="rounded p-0.5 text-[var(--tn-text-subtle)] hover:text-[var(--tn-text)]"
              onClick={() => setCollapsed((s) => { const n = new Set(s); if (n.has(c.id)) n.delete(c.id); else n.add(c.id); return n; })}>
              {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
            </button>
          ) : <span className="w-[18px]" />}
          <button data-select onClick={() => onSelect(c.id)} aria-current={isSel ? "true" : undefined} className="min-w-0 flex-1 truncate py-1 text-left max-lg:py-2">
            {c.name}{c.instances?.length ? <span className="text-[var(--tn-text-subtle)]"> ×{c.instances.length}</span> : null}
          </button>
          <button aria-label={isolated === c.id ? `Parar de isolar ${c.name}` : `Isolar ${c.name}`} onClick={() => onIsolate(isolated === c.id ? null : c.id)}
            className={`rounded p-1 ${isolated === c.id ? "text-[var(--tn-accent)]" : "text-[var(--tn-text-subtle)] opacity-0 group-hover:opacity-100 focus:opacity-100 max-lg:opacity-100 pointer-coarse:opacity-100"}`}>
            {isolated === c.id ? <EyeOff size={13} /> : <Eye size={13} />}
          </button>
        </div>
        {kids.length > 0 && open && <ul>{kids.map((k) => row(k, depth + 1))}</ul>}
      </li>
    );
  };

  return (
    <>
      <div className="border-b border-[var(--tn-border)] p-3">
        <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-[var(--tn-text-muted)]">Hierarquia</p>
        <label className="flex items-center gap-2 rounded-md border border-[var(--tn-border-input)] bg-[var(--tn-surface-2)] px-2">
          <Search size={14} className="text-[var(--tn-text-subtle)]" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filtrar peças" aria-label="Filtrar peças" className="w-full bg-transparent py-1.5 text-sm outline-none" />
        </label>
      </div>
      <ul ref={listRef} className="p-2 lg:min-h-0 lg:flex-1 lg:overflow-y-auto">
        {!scene && <li className="p-2 text-sm text-[var(--tn-text-subtle)]">Nenhum componente.</li>}
        {filtered ? filtered.map((c) => row(c, 0)) : (children.get(null) ?? []).map((c) => row(c, 0))}
      </ul>
      {scene && <p className="border-t border-[var(--tn-border)] px-3 py-2 text-xs text-[var(--tn-text-subtle)]">{scene.components.length} componentes · clique numa peça no 3D ou aqui</p>}
    </>
  );
});

/* ------------------------------------------------------------------ inspetor */
function Inspector({ component: c, scene, onSelect, onIsolate, isolated }: {
  component: Component | null; scene: TechnatomyScene | null; onSelect: (id: string) => void; onIsolate: (id: string | null) => void; isolated: string | null;
}) {
  if (!scene) return <p className="text-sm text-[var(--tn-text-muted)]">Sem cena carregada.</p>;
  if (!c) {
    return (
      <div className="space-y-4 text-sm">
        <p className="text-[var(--tn-text-muted)]">Selecione uma peça no viewport ou na hierarquia para ver função, material, especificações e grau de confiança.</p>
        <div>
          <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-[var(--tn-text-muted)]">Peças principais</p>
          <ul className="space-y-1">
            {scene.components.filter((x) => x.parent && x.category !== "assembly" && x.specs.length).slice(0, 8).map((x) => (
              <li key={x.id}><button onClick={() => onSelect(x.id)} className="w-full truncate rounded-md px-2 py-1.5 text-left hover:bg-[var(--tn-surface-2)]">{x.name}</button></li>
            ))}
          </ul>
        </div>
        <Shortcuts />
      </div>
    );
  }
  const parent = c.parent ? scene.components.find((x) => x.id === c.parent) : null;
  const conns = scene.connections.filter((k) => k.from === c.id || k.to === c.id);
  return (
    <div className="space-y-5 text-sm">
      <div>
        <p className="text-xs text-[var(--tn-text-subtle)]">{CATEGORY_LABEL[c.category]}{parent && <> · em <button className="underline" onClick={() => onSelect(parent.id)}>{parent.name}</button></>}</p>
        <h2 className="mt-1 text-lg font-semibold leading-tight">{c.name}</h2>
        <div className="mt-3 flex gap-2">
          <button onClick={() => onIsolate(isolated === c.id ? null : c.id)} className="flex items-center gap-1.5 rounded-md border border-[var(--tn-border-input)] px-2.5 py-1 text-xs hover:border-[var(--tn-accent)]">
            {isolated === c.id ? <EyeOff size={13} /> : <Focus size={13} />}{isolated === c.id ? "Mostrar tudo" : "Isolar"}
          </button>
        </div>
      </div>
      {c.function && <Section title="Função"><p className="leading-relaxed text-[var(--tn-text-muted)]">{c.function}</p></Section>}
      <Section title="Material">
        <p>{MATERIAL_LABEL[c.material] ?? c.material}</p>
      </Section>
      {c.specs.length > 0 && (
        <Section title="Especificações">
          <table className="w-full text-[13px]">
            <tbody>
              {c.specs.map((s, i) => (
                <tr key={i} className="border-b border-[var(--tn-border)] last:border-0">
                  <td className="py-1.5 pr-2 text-[var(--tn-text-muted)]">{s.key}</td>
                  <td className="py-1.5 text-right font-mono tabular-nums">{String(s.value)}{s.unit ? ` ${s.unit}` : ""}</td>
                  <td className="py-1.5 pl-2 text-right"><NatureBadge nature={s.nature} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </Section>
      )}
      <Section title="Confiança da representação">
        <div className="flex items-center gap-2">
          <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-[var(--tn-surface-3)]" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(c.confidence * 100)} aria-label="Confiança">
            <div className="h-full rounded-full bg-[var(--tn-text-muted)]" style={{ width: `${c.confidence * 100}%` }} />
          </div>
          <span className="font-mono text-xs tabular-nums">{Math.round(c.confidence * 100)}%</span>
        </div>
        <p className="mt-1 text-xs text-[var(--tn-text-subtle)]">{c.inferred ? "Geometria inferida (não medida)." : "Geometria curada a partir de referência."}</p>
      </Section>
      {conns.length > 0 && (
        <Section title="Conexões">
          <ul className="space-y-1">
            {conns.map((k) => { const other = k.from === c.id ? k.to : k.from; const o = scene.components.find((x) => x.id === other);
              return <li key={k.id}><button onClick={() => onSelect(other)} className="text-left hover:underline">{CONNECTION_LABEL[k.kind] ?? k.kind} → {o?.name ?? other}</button>{k.label && <span className="text-[var(--tn-text-subtle)]"> · {k.label}</span>}</li>; })}
          </ul>
        </Section>
      )}
    </div>
  );
}

function SceneInfo({ scene }: { scene: TechnatomyScene | null }) {
  if (!scene) return <p className="text-sm text-[var(--tn-text-muted)]">Sem cena carregada.</p>;
  const list = (title: string, items: string[]) => items.length > 0 && (
    <Section title={title}><ul className="list-disc space-y-1 pl-4 text-[var(--tn-text-muted)]">{items.map((x, i) => <li key={i}>{x}</li>)}</ul></Section>
  );
  return (
    <div className="space-y-5 text-sm">
      <div>
        <h2 className="text-base font-semibold">{scene.title}</h2>
        <p className="mt-2 leading-relaxed text-[var(--tn-text-muted)]">{scene.summary}</p>
      </div>
      {scene.animations.length > 0 && (
        <Section title="Animações">
          <ul className="space-y-2">{scene.animations.map((a) => <li key={a.id}><p className="font-medium">{a.name}</p><p className="text-[var(--tn-text-muted)]">{a.description}</p></li>)}</ul>
        </Section>
      )}
      {list("Hipóteses", scene.assumptions)}
      {list("Incertezas", scene.uncertainties)}
      {list("Limitações", scene.limitations)}
      {scene.references.length > 0 && (
        <Section title="Referências">
          <ul className="space-y-2">
            {scene.references.map((r) => (
              <li key={r.id} className="flex gap-2"><BookMarked size={14} className="mt-0.5 shrink-0 text-[var(--tn-text-subtle)]" />
                <span>{r.url ? <a href={r.url} target="_blank" rel="noreferrer noopener" className="underline">{r.title}</a> : r.title} <span className="text-[var(--tn-text-subtle)]">({REF_KIND[r.kind] ?? r.kind})</span></span>
              </li>
            ))}
          </ul>
        </Section>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ assistente de IA */
interface JobStep { step: string; status: string; detail: unknown }
interface PastJob { id: string; status: string; mode: string; prompt: string; error: string | null; created_at: string }
function AiAssistant({ project, canGenerate, signedIn, hasScene, generation, onScene }: {
  project: { id: string; title: string; mine: boolean } | null; canGenerate: boolean; signedIn: boolean; hasScene: boolean;
  generation: GenerationOptions | null; onScene: (s: TechnatomyScene) => void;
}) {
  const [prompt, setPrompt] = useState("");
  const [mode, setMode] = useState<"create" | "refine">(hasScene ? "refine" : "create");
  const profiles = generation?.profiles ?? [];
  // começa no perfil padrão do sistema; se ele estiver desabilitado, no mais leve da lista
  const [profile, setProfile] = useState<string | null>(() => profiles.find((p) => p.id === generation?.defaultProfile)?.id ?? profiles[0]?.id ?? null);
  const [job, setJob] = useState<{ id: string; status: string; error?: string | null } | null>(null);
  const [steps, setSteps] = useState<JobStep[]>([]);
  const [err, setErr] = useState<{ message: string; code?: string } | null>(null);
  const [history, setHistory] = useState<PastJob[]>([]);
  const path = usePathname();
  const mine = !!project?.mine && signedIn;
  const projectId = project?.id ?? null;

  // histórico real de pedidos deste projeto (o que foi pedido e no que deu)
  const loadHistory = useCallback(async () => {
    if (!projectId || !mine) return;
    const r = await api<{ jobs: PastJob[] }>(`/api/projects/${projectId}`);
    if (r.ok) setHistory(r.data.jobs ?? []);
  }, [projectId, mine]);
  useEffect(() => { void loadHistory(); }, [loadHistory]);
  const jobStatus = job?.status;
  useEffect(() => { if (jobStatus && ["succeeded", "failed", "cancelled"].includes(jobStatus)) void loadHistory(); }, [jobStatus, loadHistory]);

  useEffect(() => {
    if (!job || ["succeeded", "failed", "cancelled"].includes(job.status) || !project) return;
    const t = setInterval(async () => {
      const r = await api<{ job: { id: string; status: string; error: string | null }; steps: JobStep[] }>(`/api/jobs/${job.id}`);
      if (!r.ok) return;
      setJob(r.data.job); setSteps(r.data.steps);
      if (r.data.job.status === "succeeded") {
        const p = await api<{ current: { tsf: unknown } | null }>(`/api/projects/${project.id}`);
        if (p.ok && p.data.current) onScene(parseSceneOrThrow(p.data.current.tsf));
      }
    }, 1500);
    return () => clearInterval(t);
  }, [job, project, onScene]);

  if (!signedIn) {
    return (
      <div className="space-y-3 text-sm">
        <p>O assistente gera e refina cenas a partir de uma descrição, usando o Claude no servidor.</p>
        <Link href={`/login?next=${encodeURIComponent(path)}`} className="inline-block rounded-md bg-[var(--tn-accent)] px-3 py-1.5 font-medium text-[var(--tn-on-accent)]">Entrar para usar</Link>
      </div>
    );
  }
  if (!project) {
    return (
      <div className="space-y-3 text-sm">
        <p>Esta é uma cena de demonstração curada. Para gerar ou refinar com IA, crie um projeto seu.</p>
        <Link href="/dashboard" className="inline-block rounded-md bg-[var(--tn-accent)] px-3 py-1.5 font-medium text-[var(--tn-on-accent)]">Ir para Projetos</Link>
      </div>
    );
  }
  if (!canGenerate || !project.mine) return <p className="text-sm text-[var(--tn-text-muted)]">Seu papel não permite gerar cenas neste projeto.</p>;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setErr(null); setSteps([]);
    const r = await api<{ jobId: string }>(`/api/projects/${project.id}/generate`, { body: { prompt, mode, ...(profile ? { profile } : {}) } });
    if (!r.ok) { setErr({ message: r.data.message ?? "Não foi possível enfileirar a geração.", code: r.data.error }); return; }
    setJob({ id: r.data.jobId, status: "queued" });
  };
  const running = job && !["succeeded", "failed", "cancelled"].includes(job.status);
  // sem nenhum perfil habilitado não há o que enviar: o servidor recusaria o pedido
  const noProfile = generation !== null && profiles.length === 0;
  // arredonda para baixo: o texto nunca promete mais tempo do que o ambiente dá
  const limit = generation?.timeLimitSeconds;
  const limitText = limit ? (limit >= 60 ? `cerca de ${Math.floor(limit / 60)} min` : "menos de 1 min") : null;
  return (
    <div className="space-y-4 text-sm">
      <form onSubmit={submit} className="space-y-3">
        <label className="block">
          <span className="text-xs font-semibold uppercase tracking-wider text-[var(--tn-text-muted)]">Pedido</span>
          <textarea value={prompt} onChange={(e) => setPrompt(e.target.value)} rows={5} required minLength={3} maxLength={4000}
            placeholder={hasScene ? "Ex.: acrescente o rolamento traseiro e explique a função do sensor Hall." : "Ex.: motor de passo NEMA 17 em corte, com rotor híbrido e 200 passos por volta."}
            className="mt-1 w-full resize-y rounded-md border border-[var(--tn-border-input)] bg-[var(--tn-surface-2)] p-2.5 outline-none focus:border-[var(--tn-focus)]" />
        </label>
        <fieldset className="flex gap-3 text-xs">
          <legend className="sr-only">Modo</legend>
          {(["create", "refine"] as const).map((m) => (
            <label key={m} className="flex items-center gap-1.5"><input type="radio" name="mode" checked={mode === m} onChange={() => setMode(m)} disabled={m === "refine" && !hasScene} />{m === "create" ? "Criar do zero" : "Refinar a cena atual"}</label>
          ))}
        </fieldset>
        {generation && (
          <fieldset>
            <legend className="text-xs font-semibold uppercase tracking-wider text-[var(--tn-text-muted)]">Perfil</legend>
            {noProfile ? <p className="mt-2 text-[var(--tn-text-muted)]">Nenhum perfil de geração está habilitado, por isso não é possível gerar agora. Só um administrador pode habilitar um perfil; a seção Perfis de geração do Control Center mostra o estado de cada um. <Link href="/admin?tab=profiles" className="underline">Abrir o Control Center</Link></p> : (
              <div className="mt-2 grid gap-2">
                {profiles.map((p) => (
                  <label key={p.id} className={`flex items-start gap-2 rounded-md border p-2.5 ${profile === p.id ? "border-[var(--tn-accent)] bg-[var(--tn-surface-3)]" : "border-[var(--tn-border)] hover:border-[var(--tn-border-input)]"}`}>
                    <input type="radio" name="profile" checked={profile === p.id} onChange={() => setProfile(p.id)} className="mt-0.5" />
                    <span className="min-w-0">
                      <span className="block font-medium">{p.name}</span>
                      <span className="mt-0.5 block text-xs text-[var(--tn-text-muted)]">{p.modelName} · esforço {EFFORT_LABEL[p.effort] ?? p.effort}</span>
                    </span>
                  </label>
                ))}
              </div>
            )}
            {limitText !== null && !noProfile && (
              <p className="mt-2 text-xs text-[var(--tn-text-subtle)]">Neste ambiente uma geração tem {limitText} para terminar. Se passar disso ela é interrompida, e o que já foi processado também consome créditos.</p>
            )}
          </fieldset>
        )}
        <button disabled={!!running || prompt.trim().length < 3 || noProfile} className="flex w-full items-center justify-center gap-2 rounded-md bg-[var(--tn-accent)] px-3 py-2 font-medium text-[var(--tn-on-accent)] disabled:opacity-50">
          {running ? <Loader2 size={15} className="animate-spin motion-reduce:animate-none" /> : <Sparkles size={15} />}{running ? "Gerando…" : "Gerar cena"}
        </button>
        <p className="text-xs text-[var(--tn-text-subtle)]">Cada geração consome créditos da API da Anthropic cadastrada no Control Center. A saída é um arquivo de dados (TSF) validado; nada gerado é executado como código.</p>
      </form>
      {err && (
        <p role="alert" className="flex gap-2 rounded-md border border-[var(--tn-danger)] p-2.5">
          <CircleAlert size={16} className="mt-0.5 shrink-0 text-[var(--tn-danger)]" />
          <span>{err.message}{err.code === "no_ai_key" && <> <Link href="/admin?tab=ai" className="underline">Abrir o Control Center</Link></>}</span>
        </p>
      )}
      {job && (
        <div className="rounded-md border border-[var(--tn-border)] p-3">
          <p className="flex items-center gap-2 font-medium">
            {job.status === "succeeded" ? <CircleCheck size={15} className="text-[var(--tn-success)]" /> : job.status === "failed" ? <CircleAlert size={15} className="text-[var(--tn-danger)]" /> : <Loader2 size={15} className="animate-spin motion-reduce:animate-none" />}
            {JOB_LABEL[job.status] ?? job.status}
          </p>
          {job.status === "queued" && <p className="mt-1 text-xs text-[var(--tn-text-muted)]">Aguardando um executor livre. A geração não é instantânea; você pode trocar de aba enquanto isso.</p>}
          {job.error && <p className="mt-1 text-xs text-[var(--tn-danger)]">{job.error}</p>}
          {steps.length > 0 && (
            <ol className="mt-2 space-y-1 text-xs">
              {steps.map((s, i) => <li key={i} className="flex justify-between gap-2"><span>{stepName(s.step)}</span><span className="text-[var(--tn-text-subtle)]">{STEP_LABEL[s.status] ?? s.status}</span></li>)}
            </ol>
          )}
        </div>
      )}
      {history.filter((h) => h.id !== job?.id).length > 0 && (
        <section>
          <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-[var(--tn-text-muted)]">Pedidos anteriores</h3>
          <ol className="space-y-2">
            {history.filter((h) => h.id !== job?.id).map((h) => (
              <li key={h.id} className="rounded-md border border-[var(--tn-border)] p-2.5">
                <p className="line-clamp-3">{h.prompt}</p>
                <p className="mt-1 flex items-center gap-1.5 text-xs text-[var(--tn-text-muted)]">
                  {h.status === "succeeded" ? <CircleCheck size={12} className="text-[var(--tn-success)]" /> : h.status === "failed" ? <CircleAlert size={12} className="text-[var(--tn-danger)]" /> : <Loader2 size={12} />}
                  {JOB_LABEL[h.status] ?? h.status} · {h.mode === "refine" ? "refino" : "criação"} · {new Date(h.created_at).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })}
                </p>
                {h.error && <p className="mt-1 text-xs text-[var(--tn-danger)]">{h.error}</p>}
                <button type="button" onClick={() => setPrompt(h.prompt)} className="mt-1 text-xs underline">Reusar este pedido</button>
              </li>
            ))}
          </ol>
        </section>
      )}
      <a href={`/api/projects/${project.id}`} className="flex items-center gap-1.5 text-xs text-[var(--tn-text-muted)] underline"><Download size={12} />Exportar projeto (JSON)</a>
    </div>
  );
}

/* ------------------------------------------------------------------ peças pequenas */
function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return <section><h3 className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-[var(--tn-text-muted)]">{title}</h3>{children}</section>;
}
export function NatureBadge({ nature }: { nature: keyof typeof NATURE_LABEL }) {
  const n = NATURE_LABEL[nature];
  return <abbr title={`${n.label}: ${n.hint}`} className="rounded border border-[var(--tn-border-input)] px-1 py-px font-mono text-[10px] tracking-wide text-[var(--tn-text-muted)] no-underline">{n.short}</abbr>;
}
function Segmented<T extends string>({ label, value, onChange, options }: { label: string; value: T | null; onChange: (v: T) => void; options: { value: T; label: string; icon?: typeof Box }[] }) {
  return (
    <div role="group" aria-label={label} className="flex shrink-0 rounded-md border border-[var(--tn-border)] bg-[var(--tn-surface-2)] p-0.5">
      {options.map((o) => (
        <button key={o.value} onClick={() => onChange(o.value)} aria-pressed={value === null ? undefined : value === o.value}
          className={`flex items-center gap-1 whitespace-nowrap rounded px-2 py-1 text-xs ${value === o.value ? "bg-[var(--tn-surface-3)] font-semibold text-[var(--tn-text)] shadow-[inset_0_-2px_0_var(--tn-accent)]" : "text-[var(--tn-text-muted)] hover:text-[var(--tn-text)]"}`}>
          {o.icon && <o.icon size={13} />}{o.label}
        </button>
      ))}
    </div>
  );
}
function IconButton({ label, onClick, pressed, children }: { label: string; onClick: () => void; pressed?: boolean; children: React.ReactNode }) {
  return (
    <button onClick={onClick} aria-label={label} title={label} aria-pressed={pressed}
      className={`flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md border px-2 py-1.5 ${pressed ? "border-[var(--tn-accent)] bg-[var(--tn-surface-3)]" : "border-[var(--tn-border)] hover:border-[var(--tn-border-input)]"}`}>
      {children}
    </button>
  );
}
function Shortcuts() {
  const k = (s: string) => <kbd className="rounded border border-[var(--tn-border-input)] px-1 font-mono text-[11px]">{s}</kbd>;
  return (
    <div>
      <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-[var(--tn-text-muted)]">Atalhos</p>
      <ul className="space-y-1 text-[var(--tn-text-muted)]">
        <li>{k("Espaço")} reproduzir/pausar</li><li>{k("E")} explodir/montar</li><li>{k("F")} focar a seleção</li>
        <li>{k("1")}–{k("4")} modos de renderização</li><li>{k("Esc")} limpar seleção</li>
      </ul>
    </div>
  );
}

function descendants(all: Component[], id: string): string[] {
  const out: string[] = []; const stack = [id];
  while (stack.length) { const cur = stack.pop()!; for (const c of all) if (c.parent === cur) { out.push(c.id); stack.push(c.id); } }
  return out;
}

const MATERIAL_LABEL: Record<string, string> = {
  steel: "Aço", stainless: "Aço inoxidável", cast_iron: "Ferro fundido", aluminum: "Alumínio", copper: "Cobre", brass: "Latão",
  titanium: "Titânio", plastic: "Plástico", rubber: "Borracha", glass: "Vidro", ceramic: "Cerâmica", magnet: "Ímã (NdFeB)",
  pcb: "Placa de circuito (FR-4)", silicon: "Silício", solder: "Solda", carbon: "Carbono", fluid: "Fluido", energy: "Energia (visualização)", generic: "Genérico",
};
const CONNECTION_LABEL: Record<string, string> = {
  fixed: "Fixo", bearing: "Mancal", gear_mesh: "Engrenamento", belt: "Correia", electrical: "Elétrica", signal: "Sinal", fluid: "Fluido", thermal: "Térmica", magnetic: "Magnética",
};
const REF_KIND: Record<string, string> = {
  datasheet: "datasheet", standard: "norma", manual: "manual", paper: "artigo", textbook: "livro-texto", web: "web", user_document: "documento enviado", model_knowledge: "conhecimento do modelo",
};
const JOB_LABEL: Record<string, string> = { queued: "Na fila", running: "Gerando", succeeded: "Cena gerada e validada", failed: "Falhou", cancelled: "Cancelado" };
const STEP_LABEL: Record<string, string> = { running: "em andamento", ok: "ok", warning: "com aviso", error: "erro" };
const EFFORT_LABEL: Record<string, string> = { low: "baixo", medium: "médio", high: "alto", xhigh: "muito alto", max: "máximo" };
/** Nome legível de uma etapa do pipeline ("repair_1", "validate_2"…). */
function stepName(step: string): string {
  const [base, n] = step.split("_");
  const name = { context: "Preparar contexto e prompts", generate: "Gerar com o Claude", validate: "Compilar e validar", repair: "Reparar com o Claude", persist: "Salvar nova versão" }[base ?? ""];
  if (!name) return step;
  return base === "validate" && n ? `${name} (${n}ª vez)` : base === "repair" && n ? `${name} (tentativa ${n})` : name;
}
