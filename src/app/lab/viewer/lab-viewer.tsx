"use client";
/** Protótipo funcional de baixa fidelidade do viewport (valida motor, não o visual final). */
import { useEffect, useRef, useState } from "react";
import { TechnatomyViewer, type RenderMode } from "@/engine/viewer";
import { DEMO_SCENES } from "@/scene/demos";
import { parseSceneOrThrow } from "@/scene/validate";

export function LabViewer() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const viewer = useRef<TechnatomyViewer | null>(null);
  const [sceneId, setSceneId] = useState<string | null>(null);
  const [explode, setExplode] = useState(0);
  const [mode, setMode] = useState<RenderMode>("solid");
  const [playing, setPlaying] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [fps, setFps] = useState(0);

  useEffect(() => {
    const v = new TechnatomyViewer(canvas.current!, { onSelect: setSelected, onFrame: (f) => setFps(Math.round(f.fps)) });
    viewer.current = v;
    (window as unknown as { __viewer: TechnatomyViewer }).__viewer = v;
    return () => v.dispose();
  }, []);
  useEffect(() => {
    setSceneId(new URLSearchParams(location.search).get("scene") ?? "bldc-outrunner-2212");
  }, []);
  useEffect(() => {
    if (!sceneId) return;
    viewer.current?.load(parseSceneOrThrow(DEMO_SCENES[sceneId]));
    setSelected(null);
  }, [sceneId]);

  const scene = DEMO_SCENES[sceneId ?? "bldc-outrunner-2212"]!;
  const sel = scene.components.find((c) => c.id === selected);
  return (
    <div className="grid h-screen grid-cols-[1fr_300px]">
      <div className="relative">
        <canvas ref={canvas} className="h-full w-full" data-testid="viewport" />
        <div className="absolute left-3 top-3 flex flex-wrap gap-2 text-xs">
          <select value={sceneId ?? ""} onChange={(e) => setSceneId(e.target.value)} className="rounded bg-slate-800 px-2 py-1">
            {Object.values(DEMO_SCENES).map((s) => <option key={s.id} value={s.id}>{s.title}</option>)}
          </select>
          {(["solid", "xray", "wireframe", "technical"] as RenderMode[]).map((m) => (
            <button key={m} onClick={() => { setMode(m); viewer.current?.setMode(m); }} className={`rounded px-2 py-1 ${mode === m ? "bg-teal-500 text-slate-950" : "bg-slate-800"}`}>{m}</button>
          ))}
          <button onClick={() => { viewer.current?.play(!playing); setPlaying(!playing); }} className="rounded bg-slate-800 px-2 py-1">{playing ? "pausar" : "animar"}</button>
          <label className="flex items-center gap-1 rounded bg-slate-800 px-2 py-1">explodir
            <input type="range" min={0} max={1} step={0.01} value={explode} onChange={(e) => { const x = +e.target.value; setExplode(x); viewer.current?.setExplode(x); }} />
          </label>
          <span className="rounded bg-slate-800 px-2 py-1 tabular-nums">{fps} fps</span>
        </div>
      </div>
      <aside className="overflow-auto border-l border-slate-800 p-3 text-sm">
        <h1 className="font-semibold">{scene.title}</h1>
        {sel ? (<div className="mt-3"><h2 className="text-teal-300">{sel.name}</h2><p className="text-slate-300">{sel.function}</p></div>) : <p className="mt-3 text-slate-400">Clique numa peça.</p>}
      </aside>
    </div>
  );
}
