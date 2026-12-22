import type { ReactNode } from "react";

/** The eight-pointed girih star: a square and the same square turned by 45°. Always decorative. */
export function GirihStar({ className, ring = false }: { className?: string; ring?: boolean }) {
  return (
    <svg viewBox="0 0 100 100" className={className} aria-hidden="true">
      <path d="M22 22h56v56H22z" />
      <path d="M50 10.4 89.6 50 50 89.6 10.4 50z" />
      {ring ? <circle cx="50" cy="50" r="13" fill="none" /> : null}
    </svg>
  );
}

/** A star in the colour of a verdict or claim state. The words beside it carry the meaning. */
export function GirihSeal({ tone, size, children }: { tone: string; size?: "large"; children?: ReactNode }) {
  return (
    <span className="girih-seal" data-tone={tone} data-size={size} aria-hidden="true">
      <GirihStar ring={!children} />
      {children ? <span>{children}</span> : null}
    </span>
  );
}
