"use client";

import { X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { CHECK_STATE_EVENT, mascotCopy, writeMascot, type MascotSettings } from "../client/mascot.ts";
import { useLanguage } from "#src/shared/ui/LanguageProvider.tsx";

// Sprite sheet: 8 columns × 9 rows of 192×208 cells.
const ANIMATIONS = {
  idle: { row: 0, frames: 6, ms: 220 },
  runRight: { row: 1, frames: 8, ms: 90 },
  runLeft: { row: 2, frames: 8, ms: 90 },
  wave: { row: 3, frames: 4, ms: 170 },
  jump: { row: 4, frames: 5, ms: 130 },
  waiting: { row: 6, frames: 6, ms: 230 },
  review: { row: 8, frames: 6, ms: 260 },
} as const;
type Action = keyof typeof ANIMATIONS;

/** How far (px) the panda may stroll left of its corner. Small on purpose: it must stay out of the way. */
const RANGE = 140;
const SPEED_PX_PER_S = 45;

export function MascotPanda({ settings }: { settings: MascotSettings }) {
  const { locale } = useLanguage();
  const copy = mascotCopy[locale];
  const [chosen, setAction] = useState<Action>("wave");
  const [offset, setOffset] = useState(0);
  const [travelSeconds, setTravelSeconds] = useState(0);
  const [frame, setFrame] = useState(0);
  const [busy, setBusy] = useState(false);
  const [typing, setTyping] = useState(false);
  const [still, setStill] = useState(false);
  const offsetRef = useRef(0);

  useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setStill(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);

  // Step aside while the person types: on a phone the keyboard leaves little room.
  useEffect(() => {
    const update = () => setTyping(Boolean(document.activeElement?.matches("textarea, input[type=text], input[type=search]")));
    document.addEventListener("focusin", update);
    document.addEventListener("focusout", update);
    return () => { document.removeEventListener("focusin", update); document.removeEventListener("focusout", update); };
  }, []);

  useEffect(() => {
    const onCheck = (event: Event) => setBusy(Boolean((event as CustomEvent<boolean>).detail));
    window.addEventListener(CHECK_STATE_EVENT, onCheck);
    return () => window.removeEventListener(CHECK_STATE_EVENT, onCheck);
  }, []);

  // With walking switched off mid-stroll the panda simply stands.
  const action: Action = !settings.walk && (chosen === "runLeft" || chosen === "runRight") ? "idle" : chosen;
  const current: Action = busy ? "review" : action;

  // Frame clock. Paused for reduced motion.
  useEffect(() => {
    if (still) return;
    const { frames, ms } = ANIMATIONS[current];
    const timer = window.setInterval(() => setFrame(value => (value + 1) % frames), ms);
    return () => window.clearInterval(timer);
  }, [current, still]);

  // Behaviour: mostly idle, now and then a stroll, a wave or a little hop.
  useEffect(() => {
    if (still || busy) return;
    const duration = action === "idle" || action === "waiting" ? 4000 + Math.random() * 5000
      : action === "runLeft" || action === "runRight" ? travelSeconds * 1000 : 1400;
    const timer = window.setTimeout(() => {
      setFrame(0);
      if (action !== "idle") { setAction("idle"); return; }
      const roll = Math.random();
      if (roll < 0.45 && settings.walk) {
        const target = Math.round(Math.random() * RANGE);
        const distance = target - offsetRef.current;
        if (Math.abs(distance) < 30) { setAction("waiting"); return; }
        setTravelSeconds(Math.abs(distance) / SPEED_PX_PER_S);
        offsetRef.current = target;
        setOffset(target);
        // A larger offset is further from the corner: left of a right corner, right of a left one.
        setAction((distance > 0) === (settings.side === "right") ? "runLeft" : "runRight");
      } else setAction(roll < 0.65 ? "wave" : roll < 0.8 ? "jump" : "waiting");
    }, duration);
    return () => window.clearTimeout(timer);
  }, [action, travelSeconds, still, busy, settings.walk, settings.side]);

  const { row, frames } = ANIMATIONS[still ? "idle" : current];
  const column = still ? 0 : frame % frames;

  return (
    <div
      className="mascot" data-typing={typing} data-size={settings.size} data-side={settings.side} data-testid="mascot"
      style={{ transform: `translateX(${settings.side === "right" ? -offset : offset}px)`, transitionDuration: `${travelSeconds}s` }}
    >
      <button type="button" className="mascot-remove focus-ring" aria-label={copy.remove} title={copy.remove} onClick={() => writeMascot({ on: false })}>
        <X size={13} aria-hidden="true" />
      </button>
      <button
        type="button" className="mascot-body focus-ring" aria-label={copy.wave}
        onClick={() => { if (!still && !busy) { setFrame(0); setAction("wave"); } }}
      >
        <span
          className="mascot-sprite" aria-hidden="true"
          style={{ backgroundPosition: `${(column / 7) * 100}% ${(row / 8) * 100}%` }}
        />
      </button>
    </div>
  );
}
