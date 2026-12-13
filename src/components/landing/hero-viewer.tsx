"use client";
/** Demo 3D real da landing: mesma engine do Studio, com câmera em rotação lenta e animação ligada. */
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Play, Pause, Layers, Box, ArrowRight } from "lucide-react";
import { TechnatomyViewer } from "@/engine/viewer";
import { demoScenes } from "@/lib/catalog";

const SHORT_TITLE: Record<string, string> = {
  "bldc-outrunner-2212": "Motor brushless",
  "engine-inline4-otto": "Motor 4 cilindros",
  "esp32-devkit": "Placa ESP32",
};

export function HeroViewer() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const viewer = useRef<TechnatomyViewer | null>(null);
  const scenes = demoScenes();
  const [idx, setIdx] = useState(0);
  const [exploded, setExploded] = useState(false);
  const [playing, setPlaying] = useState(true);
  const [hover, setHover] = useState<string | null>(null);
  const scene = scenes[idx]!;

  useEffect(() => {
    const v = new TechnatomyViewer(canvas.current!, { onHover: setHover });
    // vitrine dentro de uma página que rola: a roda do mouse e o arrasto vertical no toque continuam rolando a página
    v.setZoomEnabled(false);
    canvas.current!.style.touchAction = "pan-y";
    // as barras de vidro cobrem o topo e a base do canvas: o modelo é enquadrado na área livre entre elas
    v.setViewInsets({ top: 60, bottom: 54 }, true);
    viewer.current = v;
    return () => v.dispose();
  }, []);
  useEffect(() => {
    const v = viewer.current; if (!v) return;
    v.load(scene); v.setAutoRotate(true, 0.5);
    v.play(playing); v.setExplode(exploded ? 1 : 0, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scene]);

  const hovered = hover ? scene.components.find((c) => c.id === hover) : null;
  return (
    <div className="relative h-full min-h-[420px] overflow-hidden rounded-[14px] border border-[var(--tn-border)] bg-[var(--tn-bg)]">
      <canvas ref={canvas} className="block h-full w-full" aria-label={`Modelo 3D interativo: ${scene.title}. Arraste para girar.`} role="img" />
      <div className="tn-glass absolute left-3 right-3 top-3 flex flex-wrap items-center gap-2 rounded-[10px] border border-[var(--tn-border)] p-1.5">
        <div role="tablist" aria-label="Demonstração" className="flex flex-wrap gap-1">
          {scenes.map((s, i) => (
            <button key={s.id} role="tab" aria-selected={i === idx} onClick={() => setIdx(i)}
              className={`rounded-md px-2.5 py-1 text-xs ${i === idx ? "bg-[var(--tn-surface-3)] font-semibold shadow-[inset_0_-2px_0_var(--tn-accent)]" : "text-[var(--tn-text-muted)] hover:text-[var(--tn-text)]"}`}>
              {SHORT_TITLE[s.id] ?? s.title.split("(")[0]!.trim()}
            </button>
          ))}
        </div>
        <div className="ml-auto flex gap-1">
          <button onClick={() => { const e = !exploded; setExploded(e); viewer.current?.setExplode(e ? 1 : 0); }} aria-pressed={exploded}
            className="flex items-center gap-1.5 rounded-md border border-[var(--tn-border-input)] px-2.5 py-1 text-xs hover:border-[var(--tn-accent)]">
            {exploded ? <Box size={13} /> : <Layers size={13} />}{exploded ? "Montar" : "Explodir"}
          </button>
          <button onClick={() => { const p = !playing; setPlaying(p); viewer.current?.play(p); }} aria-label={playing ? "Pausar animação" : "Reproduzir animação"}
            className="flex items-center rounded-md border border-[var(--tn-border-input)] px-2 py-1 hover:border-[var(--tn-accent)]">
            {playing ? <Pause size={13} /> : <Play size={13} />}
          </button>
        </div>
      </div>
      <div className="tn-glass absolute bottom-3 left-3 right-3 flex items-center justify-between gap-3 rounded-[10px] border border-[var(--tn-border)] px-3 py-2 text-xs">
        <span className="min-w-0 truncate">{hovered ? <><b>{hovered.name}</b> <span className="text-[var(--tn-text-muted)]">— {hovered.function}</span></> : <span className="text-[var(--tn-text-muted)]">Passe o mouse sobre uma peça · arraste para girar</span>}</span>
        <Link href={`/studio/demo/${scene.id}`} className="flex shrink-0 items-center gap-1 font-semibold text-[var(--tn-accent)] hover:underline">Abrir no Studio <ArrowRight size={13} /></Link>
      </div>
    </div>
  );
}
