import { getCurrentUser } from "@/server/auth/current";
import { can } from "@/server/auth/rbac";
import { SideRail } from "./side-rail";

/** Casca das telas do aplicativo: trilho lateral (barra inferior em telas estreitas) + área de conteúdo rolável. */
export async function AppShell({ children, fullBleed = false }: { children: React.ReactNode; fullBleed?: boolean }) {
  const user = await getCurrentUser();
  const rail = user ? { name: user.displayName ?? user.email, role: user.role, isAdmin: can(user.role, "admin.access") } : null;
  return (
    <div className="flex h-dvh flex-col-reverse overflow-hidden md:flex-row">
      <SideRail user={rail} />
      <main id="conteudo" className={`min-w-0 flex-1 ${fullBleed ? "overflow-hidden" : "overflow-y-auto"}`}>{children}</main>
    </div>
  );
}

export function PageHeader({ eyebrow, title, description, actions }: { eyebrow?: string; title: string; description?: string; actions?: React.ReactNode }) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-4 border-b border-[var(--tn-border)] px-4 pb-5 pt-6 md:px-8 md:pb-6 md:pt-8">
      <div>
        {eyebrow && <p className="text-xs font-medium uppercase tracking-[0.16em] text-[var(--tn-accent)]">{eyebrow}</p>}
        <h1 className="mt-1 text-xl font-semibold md:text-2xl">{title}</h1>
        {description && <p className="mt-1 max-w-2xl text-[var(--tn-text-muted)]">{description}</p>}
      </div>
      {actions && <div className="flex gap-2">{actions}</div>}
    </header>
  );
}
