/** Marca TECHNATOMY: cubo isométrico em arame com camadas explodidas abaixo (identidade proposta pelo Cláudio). */
export function LogoMark({ size = 28, className = "" }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" fill="none" aria-hidden className={className}>
      <g stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round">
        <path d="M16 3 L26 8.5 L16 14 L6 8.5 Z" />
        <path d="M6 8.5 V15 L16 20.5 L26 15 V8.5" />
        <path d="M16 14 V20.5" />
      </g>
      <g stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" opacity="0.7">
        <path d="M6 19.5 L16 25 L26 19.5" />
      </g>
      <g stroke="currentColor" strokeWidth="1.1" strokeLinejoin="round" opacity="0.45">
        <path d="M6 24 L16 29.5 L26 24" />
      </g>
    </svg>
  );
}

export function Wordmark({ className = "" }: { className?: string }) {
  return (
    <span className={`inline-flex items-center gap-2 font-semibold tracking-[0.18em] ${className}`}>
      <LogoMark className="text-[var(--tn-accent)]" />
      <span>TECHNATOMY</span>
    </span>
  );
}
