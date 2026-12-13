import Link from "next/link";
import { ArrowRight, Layers, Sparkles, ShieldCheck, Gauge, BookOpen, Compass, Box } from "lucide-react";
import { Wordmark } from "@/components/brand";
import { HeroViewer } from "@/components/landing/hero-viewer";
import { SceneThumbnail } from "@/components/scene/thumbnail";
import { demoScenes, DOMAIN_LABEL, sceneStats } from "@/lib/catalog";
import { getCurrentUser } from "@/server/auth/current";

export default async function Landing() {
  const user = await getCurrentUser();
  const scenes = demoScenes();
  return (
    <div className="min-h-dvh">
      <header className="sticky top-0 z-10 border-b border-[var(--tn-border)] bg-[var(--tn-bg)]/90 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-7xl items-center gap-3 px-4 sm:gap-6 sm:px-6">
          <Link href="/" aria-label="Technatomy — início"><Wordmark className="text-sm" /></Link>
          <nav aria-label="Principal" className="hidden gap-5 text-sm text-[var(--tn-text-muted)] md:flex">
            <Link href="/explorer" className="hover:text-[var(--tn-text)]">Explorer</Link>
            <Link href="/studio" className="hover:text-[var(--tn-text)]">Studio</Link>
            <Link href="/atlas" className="hover:text-[var(--tn-text)]">Atlas</Link>
            <Link href="/knowledge" className="hover:text-[var(--tn-text)]">Knowledge</Link>
          </nav>
          <div className="ml-auto flex items-center gap-2 text-sm">
            {user ? (
              <Link href="/dashboard" className="whitespace-nowrap rounded-md bg-[var(--tn-accent)] px-3.5 py-1.5 font-medium text-[var(--tn-on-accent)]">Meus projetos</Link>
            ) : (
              <>
                <Link href="/login" className="rounded-md px-3 py-1.5 text-[var(--tn-text-muted)] hover:text-[var(--tn-text)]">Entrar</Link>
                <Link href="/explorer" className="whitespace-nowrap rounded-md bg-[var(--tn-accent)] px-3.5 py-1.5 font-medium text-[var(--tn-on-accent)]">Explorar agora</Link>
              </>
            )}
          </div>
        </div>
      </header>

      <section className="tn-grid-bg border-b border-[var(--tn-border)]">
        <div className="mx-auto grid max-w-7xl grid-cols-1 items-center gap-10 px-4 py-10 sm:px-6 sm:py-14 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
          <div className="tn-rise">
            <p className="text-xs font-medium uppercase tracking-[0.2em] text-[var(--tn-accent)]">The Anatomy of Technology</p>
            <h1 className="mt-3 text-4xl font-semibold leading-[1.1] md:text-5xl">Explore. Disassemble.<br />Understand.</h1>
            <p className="mt-5 max-w-md text-base leading-relaxed text-[var(--tn-text-muted)]">
              Modelos 3D interativos de motores, placas e máquinas: desmonte peça por peça, veja cada mecanismo em movimento
              e descubra de onde vem cada número. Descreva um objeto e o Claude monta a cena para você.
            </p>
            <div className="mt-7 flex flex-wrap gap-3">
              <Link href="/studio/demo/bldc-outrunner-2212" className="flex items-center gap-2 rounded-md bg-[var(--tn-accent)] px-4 py-2.5 font-medium text-[var(--tn-on-accent)]">
                Abrir o Studio <ArrowRight size={16} />
              </Link>
              <Link href="/explorer" className="flex items-center gap-2 rounded-md border border-[var(--tn-border-input)] px-4 py-2.5 hover:border-[var(--tn-accent)]">
                <Compass size={16} /> Ver a galeria
              </Link>
            </div>
            <dl className="mt-10 grid max-w-md grid-cols-3 gap-4 border-t border-[var(--tn-border)] pt-6 text-sm">
              <div><dt className="text-[var(--tn-text-subtle)]">Cenas curadas</dt><dd className="mt-1 font-mono text-xl">{scenes.length}</dd></div>
              <div><dt className="text-[var(--tn-text-subtle)]">Componentes</dt><dd className="mt-1 font-mono text-xl">{scenes.reduce((n, s) => n + s.components.length, 0)}</dd></div>
              <div><dt className="text-[var(--tn-text-subtle)]">Especificações</dt><dd className="mt-1 font-mono text-xl">{scenes.reduce((n, s) => n + sceneStats(s).specs, 0)}</dd></div>
            </dl>
          </div>
          <div className="h-[520px]"><HeroViewer /></div>
        </div>
      </section>

      <section className="mx-auto max-w-7xl px-6 py-16">
        <h2 className="text-2xl font-semibold">Uma bancada de engenharia no navegador</h2>
        <div className="mt-8 grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {[
            { icon: Layers, t: "Vista explodida em estágios", d: "Cada peça se afasta na ordem de montagem. Isole subconjuntos, corte em seção e alterne sólido, raio-X, arame e desenho técnico." },
            { icon: Gauge, t: "Mecanismos que realmente se movem", d: "Biela-manivela exata, engrenamentos com razão real e comutação elétrica: um único escalar de fase dirige toda a cena." },
            { icon: ShieldCheck, t: "Cada número diz de onde veio", d: "Especificações marcadas como datasheet, norma, típico, estimado ou ilustrativo, com grau de confiança e referências." },
            { icon: Sparkles, t: "Gerado pelo Claude, validado por schema", d: "A IA escreve dados (Technatomy Scene Format), nunca código. Um motor determinístico transforma o TSF em geometria." },
            { icon: BookOpen, t: "Atlas de peças", d: "Um catálogo que atravessa todas as cenas: rotores, bobinas, pistões, reguladores. Clique e veja a peça no contexto." },
            { icon: Box, t: "Projetos versionados", d: "Cada geração vira uma versão. Volte a qualquer ponto, refine com novos pedidos e compartilhe publicamente quando quiser." },
          ].map(({ icon: Icon, t, d }) => (
            <article key={t} className="rounded-[10px] border border-[var(--tn-border)] bg-[var(--tn-surface-1)] p-5">
              <Icon size={20} className="text-[var(--tn-accent)]" />
              <h3 className="mt-3 font-semibold">{t}</h3>
              <p className="mt-1.5 text-sm leading-relaxed text-[var(--tn-text-muted)]">{d}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="border-t border-[var(--tn-border)] bg-[var(--tn-surface-1)]">
        <div className="mx-auto max-w-7xl px-6 py-16">
          <div className="flex items-end justify-between gap-4">
            <h2 className="text-2xl font-semibold">Comece por uma destas</h2>
            <Link href="/explorer" className="text-sm text-[var(--tn-accent)] hover:underline">Ver tudo →</Link>
          </div>
          <ul className="mt-6 grid gap-4 md:grid-cols-3">
            {scenes.map((s) => (
              <li key={s.id}>
                <Link href={`/studio/demo/${s.id}`} className="group flex h-full flex-col overflow-hidden rounded-[12px] border border-[var(--tn-border)] bg-[var(--tn-bg)] hover:border-[var(--tn-accent)]">
                  <div className="aspect-[16/10] overflow-hidden border-b border-[var(--tn-border)]">
                    <SceneThumbnail sceneId={s.id} alt={`Prévia 3D: ${s.title}`} className="transition-transform duration-300 group-hover:scale-[1.03] motion-reduce:transition-none" />
                  </div>
                  <div className="flex-1 p-5">
                    <p className="text-xs text-[var(--tn-text-subtle)]">{DOMAIN_LABEL[s.domain]}</p>
                    <h3 className="mt-1 font-semibold leading-snug">{s.title}</h3>
                    <p className="mt-2 line-clamp-3 text-sm text-[var(--tn-text-muted)]">{s.summary}</p>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <footer className="border-t border-[var(--tn-border)]">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-6 py-8 text-sm text-[var(--tn-text-subtle)]">
          <Wordmark className="text-xs text-[var(--tn-text-muted)]" />
          <p>Cenas curadas com valores típicos de classe; não substituem a documentação do fabricante.</p>
        </div>
      </footer>
    </div>
  );
}
