import Link from "next/link";
import { BookMarked, Ruler, ShieldCheck, Shapes, Keyboard, FileUp } from "lucide-react";
import { AppShell, PageHeader } from "@/components/shell/app-shell";
import { NatureBadgeStatic } from "@/components/scene/nature-badge";
import { demoScenes, NATURE_LABEL, REPRESENTATION_LABEL } from "@/lib/catalog";
import type { Nature, TechnatomyScene } from "@/scene/schema";

export const metadata = { title: "Knowledge Center · Technatomy" };

const REPRESENTATION_HINT: Record<TechnatomyScene["representation"], string> = {
  conceptual_illustration: "Mostra a ideia. Formas e proporções simplificadas, sem compromisso dimensional.",
  technical_representation: "Peças e relações corretas; dimensões aproximadas ou típicas da classe.",
  dimensioned_model: "Dimensões conferidas contra uma fonte: datasheet, norma ou medição.",
  explanatory_animation: "O movimento explica o funcionamento. Cinemática correta, sem cálculo de forças.",
  physical_simulation: "Grandezas físicas calculadas por um modelo simplificado.",
  validated_engineering_simulation: "Simulação conferida contra dados experimentais. Nenhuma cena do Technatomy alega este nível hoje.",
};
const REF_KIND: Record<string, string> = {
  datasheet: "Datasheet", standard: "Norma", manual: "Manual", paper: "Artigo", textbook: "Livro-texto", web: "Web", user_document: "Documento enviado", model_knowledge: "Conhecimento do modelo",
};
const GEOMETRY = [
  ["box", "Caixa com chanfro opcional"], ["cylinder", "Cilindro"], ["tube", "Tubo (raio interno e externo)"], ["cone", "Cone ou tronco de cone"],
  ["sphere", "Esfera"], ["torus", "Toroide"], ["gear", "Engrenagem (dentes, módulo, largura, furo)"], ["lathe", "Revolução de um perfil"],
  ["extrude", "Extrusão de um polígono"], ["coil", "Bobina helicoidal"],
];
const MOTION = [
  ["rotate", "Rotação com razão de voltas por ciclo (engrenagens usam a razão de transmissão)"],
  ["slider_crank", "Pistão em biela-manivela exata: x(θ) = r·cosθ + √(L² − r²·sin²θ)"],
  ["connecting_rod", "Biela com o olhal pequeno no pistão e o grande no moente"],
  ["oscillate", "Oscilação senoidal ao longo de um eixo"],
  ["glow", "Pulso de energia: corrente, combustão ou fluxo, com largura e defasagem"],
];
const GLOSSARY = [
  ["Vista explodida", "As peças se afastam ao longo da direção de montagem, em estágios, para mostrar como o conjunto se encaixa."],
  ["Fase", "Um único número de 0 a 1 que dirige todas as animações da cena. 360° de fase é um ciclo completo do mecanismo."],
  ["Corte de seção", "Um plano que remove tudo de um lado, para ver o interior sem desmontar."],
  ["Isolar", "Esconde tudo, menos a peça escolhida e as peças dentro dela."],
  ["Peça translúcida", "Ao focar uma peça interna, as que a encobrem ficam translúcidas. Esc devolve a aparência normal."],
  ["Confiança", "Quão fiel é a geometria daquela peça, de 0 a 100%. Geometria inferida é marcada como tal."],
];

export default function Knowledge() {
  const scenes = demoScenes();
  const natureCount = new Map<Nature, number>();
  for (const s of scenes) for (const c of s.components) for (const sp of c.specs) natureCount.set(sp.nature, (natureCount.get(sp.nature) ?? 0) + 1);
  const refs = scenes.flatMap((s) => s.references.map((r) => ({ ...r, sceneId: s.id, sceneTitle: s.title })));
  const used = new Set(scenes.map((s) => s.representation));
  return (
    <AppShell>
      <PageHeader eyebrow="Knowledge Center" title="Como ler o que você vê" description="De onde vêm os números, o que cada nível de representação promete e como o formato de cena funciona." />
      <div className="mx-auto max-w-5xl space-y-12 px-4 py-8 md:px-8">
        <section aria-labelledby="k-nature">
          <h2 id="k-nature" className="flex items-center gap-2 text-lg font-semibold"><ShieldCheck size={18} className="text-[var(--tn-accent)]" />A natureza de cada número</h2>
          <p className="mt-1 max-w-3xl text-[var(--tn-text-muted)]">Toda especificação carrega um selo que diz de onde o valor veio. Um diâmetro “típico” não é o diâmetro do seu motor.</p>
          <div className="mt-4 overflow-x-auto rounded-[10px] border border-[var(--tn-border)]">
            <table className="w-full text-sm">
              <thead className="bg-[var(--tn-surface-1)] text-left text-xs text-[var(--tn-text-muted)]"><tr><th className="px-4 py-2.5 font-medium">Selo</th><th className="px-4 py-2.5 font-medium">Natureza</th><th className="px-4 py-2.5 font-medium">O que significa</th><th className="px-4 py-2.5 text-right font-medium">Nas cenas curadas</th></tr></thead>
              <tbody className="divide-y divide-[var(--tn-border)]">
                {(Object.keys(NATURE_LABEL) as Nature[]).map((n) => (
                  <tr key={n}><td className="px-4 py-2.5"><NatureBadgeStatic nature={n} /></td><td className="px-4 py-2.5 font-medium">{NATURE_LABEL[n].label}</td><td className="px-4 py-2.5 text-[var(--tn-text-muted)]">{NATURE_LABEL[n].hint}</td><td className="px-4 py-2.5 text-right font-mono">{natureCount.get(n) ?? 0}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section aria-labelledby="k-rep">
          <h2 id="k-rep" className="flex items-center gap-2 text-lg font-semibold"><Ruler size={18} className="text-[var(--tn-accent)]" />Níveis de representação</h2>
          <p className="mt-1 max-w-3xl text-[var(--tn-text-muted)]">Cada cena declara o que ela é. Uma animação explicativa não é uma simulação de engenharia.</p>
          <ol className="mt-4 grid gap-3 md:grid-cols-2">
            {(Object.keys(REPRESENTATION_LABEL) as TechnatomyScene["representation"][]).map((r, i) => (
              <li key={r} className="rounded-[10px] border border-[var(--tn-border)] bg-[var(--tn-surface-1)] p-4">
                <p className="flex items-center gap-2 font-medium"><span className="font-mono text-xs text-[var(--tn-text-subtle)]">{i + 1}</span>{REPRESENTATION_LABEL[r]}
                  {used.has(r) && <span className="ml-auto rounded-full border border-[var(--tn-border-input)] px-2 py-px text-[11px] text-[var(--tn-text-muted)]">em uso</span>}</p>
                <p className="mt-1 text-sm text-[var(--tn-text-muted)]">{REPRESENTATION_HINT[r]}</p>
              </li>
            ))}
          </ol>
        </section>

        <section aria-labelledby="k-refs">
          <h2 id="k-refs" className="flex items-center gap-2 text-lg font-semibold"><BookMarked size={18} className="text-[var(--tn-accent)]" />Referências das cenas curadas</h2>
          <ul className="mt-4 divide-y divide-[var(--tn-border)] rounded-[10px] border border-[var(--tn-border)] bg-[var(--tn-surface-1)]">
            {refs.map((r) => (
              <li key={`${r.sceneId}:${r.id}`} className="flex flex-wrap items-baseline gap-x-3 gap-y-1 px-4 py-3 text-sm">
                <span className="rounded border border-[var(--tn-border-input)] px-1.5 py-px text-[11px] text-[var(--tn-text-muted)]">{REF_KIND[r.kind] ?? r.kind}</span>
                <span className="min-w-0 flex-1">{r.url ? <a href={r.url} target="_blank" rel="noreferrer noopener" className="underline">{r.title}</a> : r.title}</span>
                <Link href={`/studio/demo/${r.sceneId}`} className="text-xs text-[var(--tn-text-muted)] hover:underline">usada em {r.sceneTitle.split("(")[0]!.trim()}</Link>
              </li>
            ))}
          </ul>
        </section>

        <section aria-labelledby="k-tsf">
          <h2 id="k-tsf" className="flex items-center gap-2 text-lg font-semibold"><Shapes size={18} className="text-[var(--tn-accent)]" />Technatomy Scene Format (TSF 0.1)</h2>
          <p className="mt-1 max-w-3xl text-[var(--tn-text-muted)]">
            Uma cena é um arquivo de dados, não um programa. A IA escreve TSF; um validador confere o arquivo; um motor determinístico o transforma em geometria.
            Comprimentos em milímetros, ângulos em graus, eixo Z para cima.
          </p>
          <div className="mt-4 grid gap-4 md:grid-cols-2">
            <div className="rounded-[10px] border border-[var(--tn-border)] bg-[var(--tn-surface-1)] p-4">
              <h3 className="text-sm font-semibold">Geometrias paramétricas</h3>
              <dl className="mt-2 space-y-1.5 text-sm">{GEOMETRY.map(([k, d]) => <div key={k} className="flex gap-3"><dt className="w-20 shrink-0 font-mono text-xs text-[var(--tn-text-muted)]">{k}</dt><dd>{d}</dd></div>)}</dl>
            </div>
            <div className="rounded-[10px] border border-[var(--tn-border)] bg-[var(--tn-surface-1)] p-4">
              <h3 className="text-sm font-semibold">Movimentos dirigidos pela fase</h3>
              <dl className="mt-2 space-y-1.5 text-sm">{MOTION.map(([k, d]) => <div key={k} className="flex gap-3"><dt className="w-28 shrink-0 font-mono text-xs text-[var(--tn-text-muted)]">{k}</dt><dd>{d}</dd></div>)}</dl>
            </div>
          </div>
        </section>

        <section aria-labelledby="k-gloss" className="grid gap-8 md:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
          <div>
            <h2 id="k-gloss" className="text-lg font-semibold">Glossário do Studio</h2>
            <dl className="mt-4 space-y-3 text-sm">{GLOSSARY.map(([t, d]) => <div key={t}><dt className="font-medium">{t}</dt><dd className="text-[var(--tn-text-muted)]">{d}</dd></div>)}</dl>
          </div>
          <div>
            <h2 className="flex items-center gap-2 text-lg font-semibold"><Keyboard size={18} className="text-[var(--tn-accent)]" />Atalhos</h2>
            <dl className="mt-4 space-y-2 text-sm">
              {[["Espaço", "Reproduzir ou pausar a animação"], ["E", "Explodir ou montar"], ["F", "Focar a peça selecionada"], ["1 a 4", "Sólido, raio-X, arame, técnico"], ["Esc", "Limpar seleção e isolamento"]].map(([k, d]) => (
                <div key={k} className="flex gap-3"><dt className="w-20 shrink-0"><kbd className="rounded border border-[var(--tn-border-input)] px-1.5 py-px font-mono text-xs">{k}</kbd></dt><dd className="text-[var(--tn-text-muted)]">{d}</dd></div>
              ))}
            </dl>
          </div>
        </section>

        <section aria-labelledby="k-docs" className="rounded-[10px] border border-dashed border-[var(--tn-border-input)] p-5">
          <h2 id="k-docs" className="flex items-center gap-2 font-semibold"><FileUp size={17} />Seus documentos como fonte</h2>
          <p className="mt-1 text-sm text-[var(--tn-text-muted)]">Enviar datasheets e manuais para embasar as gerações ainda não está disponível nesta versão. Hoje as referências vêm das cenas curadas e do que o Claude declara ao gerar.</p>
        </section>
      </div>
    </AppShell>
  );
}
