"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef, type CSSProperties, type ReactNode } from "react";
import type { Decoration } from "../domain/holiday.ts";
import "./holiday.css";

export const vars = (values: Record<`--${string}`, string | number>) => values as CSSProperties;

/** Evenly scattered numbers between 0 and 1. The same index gives the same number, so a drawing never jumps when React renders it again. */
export const scatter = (index: number, step: number) => (0.5 + index * step) % 1;

/**
 * The layer every decoration is drawn on. It lies over the top of the page, behind its text, lets every click through,
 * and scrolls away with the page. `--top` is the lower edge of the header, `--band` the lower edge of the navy band, and
 * `--space` the free height between them.
 */
export function HolidayStage({ decoration, children }: { decoration: Decoration; children: ReactNode }) {
  const stage = useRef<HTMLDivElement>(null);
  const pathname = usePathname();

  useEffect(() => {
    const layer = stage.current;
    const header = document.querySelector<HTMLElement>(".site-header");
    const band = document.querySelector<HTMLElement>(".site-hero, .page-band");
    if (!layer || !header) return;
    const measure = () => {
      const top = header.offsetHeight, bottom = band ? band.offsetTop + band.offsetHeight : top + 240;
      // The first sheet of the page rests on the band and hides its last 32 pixels.
      const space = Math.max(120, bottom - 32 - top);
      layer.style.setProperty("--top", `${top}px`);
      layer.style.setProperty("--band", `${bottom}px`);
      layer.style.setProperty("--space", `${space}px`);
      layer.style.setProperty("--room", Math.min(1, space / 268).toFixed(3));
    };
    measure();
    const size = new ResizeObserver(measure);
    size.observe(header);
    if (band) size.observe(band);
    // Out of sight, the drawing stands still.
    const sight = new IntersectionObserver(([entry]) => { layer.dataset.away = String(!entry.isIntersecting); });
    sight.observe(layer);
    return () => { size.disconnect(); sight.disconnect(); };
  }, [pathname]);

  useEffect(() => {
    document.documentElement.dataset.holiday = decoration;
    return () => { delete document.documentElement.dataset.holiday; };
  }, [decoration]);

  return <div ref={stage} className="holiday" data-decoration={decoration} aria-hidden="true">{children}</div>;
}
