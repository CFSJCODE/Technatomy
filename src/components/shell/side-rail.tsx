"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Compass, Box, BookOpen, LayoutDashboard, ShieldCheck, LogIn, LogOut, GraduationCap } from "lucide-react";
import { LogoMark } from "@/components/brand";

export interface RailUser { name: string; role: string; isAdmin: boolean }

const NAV = [
  { href: "/explorer", label: "Explorer", icon: Compass },
  { href: "/studio", label: "Studio", icon: Box },
  { href: "/atlas", label: "Atlas", icon: BookOpen },
  { href: "/knowledge", label: "Knowledge", icon: GraduationCap },
  { href: "/dashboard", label: "Projetos", icon: LayoutDashboard },
];

/**
 * Navegação principal (base de design: side-rail, rótulo sempre visível, estado ativo por forma + cor).
 * Em telas estreitas o mesmo trilho vira uma barra inferior, que é onde o polegar alcança.
 */
export function SideRail({ user }: { user: RailUser | null }) {
  const path = usePathname();
  const items = user?.isAdmin ? [...NAV, { href: "/admin", label: "Admin", icon: ShieldCheck }] : NAV;
  return (
    <nav aria-label="Principal" className="flex shrink-0 items-stretch border-t border-[var(--tn-border)] bg-[var(--tn-surface-1)] pb-[env(safe-area-inset-bottom)] md:h-full md:w-[84px] md:flex-col md:items-center md:border-r md:border-t-0 md:py-3">
      <Link href="/" aria-label="Technatomy — início" className="mb-4 hidden rounded-md p-1.5 text-[var(--tn-accent)] focus-visible:outline-2 focus-visible:outline-[var(--tn-focus)] md:block">
        <LogoMark size={30} />
      </Link>
      <ul className="flex min-w-0 flex-1 md:flex-col md:gap-1">
        {items.map(({ href, label, icon: Icon }) => {
          const active = path === href || path.startsWith(href + "/");
          return (
            <li key={href} className="min-w-0 flex-1 md:flex-none">
              <Link href={href} aria-current={active ? "page" : undefined}
                className={`group relative flex h-14 flex-col items-center justify-center gap-0.5 text-[10px] tracking-tight transition-colors duration-200 md:h-auto md:w-[72px] md:gap-1 md:rounded-lg md:px-1 md:py-2 md:text-[11px] md:tracking-normal
                  ${active ? "bg-[var(--tn-surface-3)] text-[var(--tn-text)]" : "text-[var(--tn-text-muted)] hover:bg-[var(--tn-surface-2)] hover:text-[var(--tn-text)]"}`}>
                {active && <span aria-hidden className="absolute inset-x-2 top-0 h-[3px] rounded-b bg-[var(--tn-accent)] md:inset-x-auto md:bottom-2 md:left-0 md:top-2 md:h-auto md:w-[3px] md:rounded-b-none md:rounded-r" />}
                <Icon size={20} strokeWidth={active ? 2.2 : 1.8} className={`shrink-0 ${active ? "text-[var(--tn-accent)]" : ""}`} />
                <span className={`max-w-full truncate ${active ? "font-semibold" : ""}`}>{label}</span>
              </Link>
            </li>
          );
        })}
      </ul>
      {user ? (
        <div className="flex items-center md:flex-col md:gap-1">
          <span title={`${user.name} · ${user.role}`} className="hidden h-9 w-9 items-center justify-center rounded-full bg-[var(--tn-surface-3)] text-sm font-semibold md:flex">
            {user.name.slice(0, 1).toUpperCase()}
          </span>
          <LogoutButton />
        </div>
      ) : (
        <Link href={`/login?next=${encodeURIComponent(path)}`} className="flex h-14 w-12 flex-col items-center justify-center gap-0.5 text-[10px] text-[var(--tn-text-muted)] hover:bg-[var(--tn-surface-2)] hover:text-[var(--tn-text)] md:h-auto md:w-[72px] md:gap-1 md:rounded-lg md:py-2 md:text-[11px]">
          <LogIn size={20} strokeWidth={1.8} /> Entrar
        </Link>
      )}
    </nav>
  );
}

function LogoutButton() {
  return (
    <button type="button" onClick={async () => { await fetch("/api/auth/logout", { method: "POST" }); location.assign("/"); }}
      className="flex h-14 w-12 flex-col items-center justify-center gap-0.5 text-[10px] text-[var(--tn-text-muted)] hover:bg-[var(--tn-surface-2)] hover:text-[var(--tn-text)] md:h-auto md:w-[72px] md:gap-1 md:rounded-lg md:py-1.5 md:text-[11px]">
      <LogOut size={16} /> Sair
    </button>
  );
}
