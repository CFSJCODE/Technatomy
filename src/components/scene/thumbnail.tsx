"use client";
/** Miniaturas reais: renderiza cada cena uma vez num viewer fora da tela e guarda a imagem (fila única = 1 contexto WebGL por vez). */
import { useEffect, useState } from "react";
import { TechnatomyViewer } from "@/engine/viewer";
import { demoScene } from "@/lib/catalog";

const cache = new Map<string, string>();
let queue: Promise<void> = Promise.resolve();
const frames = (n: number) => new Promise<void>((r) => { const step = () => (n-- <= 0 ? r() : requestAnimationFrame(step)); step(); });

function render(sceneId: string): Promise<string | null> {
  const job = queue.then(async () => {
    if (cache.has(sceneId)) return;
    const scene = demoScene(sceneId); if (!scene) return;
    const canvas = document.createElement("canvas");
    canvas.width = 640; canvas.height = 400;
    Object.assign(canvas.style, { position: "fixed", left: "-10000px", top: "0", width: "640px", height: "400px" });
    document.body.appendChild(canvas);
    const v = new TechnatomyViewer(canvas);
    try {
      v.setGrid(false);
      v.load(scene); v.setExplode(0.35, true);
      await frames(4);
      cache.set(sceneId, v.snapshot());
    } finally { v.dispose(); canvas.remove(); }
  });
  queue = job.catch(() => undefined);
  return job.then(() => cache.get(sceneId) ?? null, () => null);
}

export function SceneThumbnail({ sceneId, alt, className = "" }: { sceneId: string; alt: string; className?: string }) {
  const [src, setSrc] = useState<string | null>(cache.get(sceneId) ?? null);
  useEffect(() => { let live = true; if (!src) render(sceneId).then((s) => live && setSrc(s)); return () => { live = false; }; }, [sceneId, src]);
  return src
    ? <img src={src} alt={alt} className={`h-full w-full object-cover ${className}`} />
    : <div role="img" aria-label={`${alt} (carregando prévia)`} className={`h-full w-full animate-pulse bg-[var(--tn-surface-2)] motion-reduce:animate-none ${className}`} />;
}
