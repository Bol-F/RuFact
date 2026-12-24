"use client";

import { HolidayStage, vars } from "./HolidayStage.tsx";
import type { Motion } from "./motion.ts";
import "./hearts.css";

const RED = "#bb334d", ROSE = "#eba9ae", BRASS = "#dcc083";
const LEAVES = { red: ["#c94a61", RED, "#9a263e", "#7d1c32"], rose: ["#f6cdcd", ROSE, "#dc8f98", "#c67480"] };
const HEART = "M0-52C14-84 46-98 70-86C98-72 101-32 82 2C62 38 24 60 0 94C-24 60-62 38-82 2C-101-32-98-72-70-86C-46-98-14-84 0-52Z";
const HALF = "M0-52C14-84 46-98 70-86C98-72 101-32 82 2C62 38 24 60 0 94Z";

/** The outline of the eight-pointed star, points up. */
const star = (x: number, y: number, size: number) => `M${Array.from({ length: 16 }, (_, index) => {
  const turn = index * Math.PI / 8, reach = index % 2 ? size * 0.7654 : size;
  return `${(x + reach * Math.sin(turn)).toFixed(1)} ${(y - reach * Math.cos(turn)).toFixed(1)}`;
}).join("L")}Z`;
/** Stars that touch point to point leave crosses between them: the pattern of the carved window screens of Bukhara and Khiva. */
const TILE = 46;
const SCREEN = [-2, -1, 0, 1, 2].flatMap(column => [-1, 0, 1, 2].map(row => star(column * TILE, row * TILE - 8, TILE / 2))).join("");

type Kind = "red" | "rose" | "cut";
/** Threads beside the large heart: distance from it, then height, size and paper of each heart on the thread. */
const threads: { x: number; hearts: [y: number, size: number, kind: Kind][] }[] = [
  { x: -322, hearts: [[52, 32, "rose"], [106, 24, "red"]] },
  { x: -244, hearts: [[34, 24, "red"], [100, 42, "cut"], [162, 26, "rose"]] },
  { x: -166, hearts: [[62, 36, "red"], [128, 26, "rose"]] },
  { x: 158, hearts: [[36, 24, "rose"], [98, 38, "red"], [162, 28, "cut"]] },
  { x: 224, hearts: [[66, 26, "red"], [120, 34, "rose"]] },
];
const small = threads.flatMap(({ hearts }) => hearts);
const motion: Motion[] = [
  { pieces: ".hearts-thread", paces: threads.map((_, index) => ({ seconds: 6.5 + index * 0.5, ahead: index * 2.1 })), frames: [{ rotate: "-1.8deg" }, { rotate: "1.8deg" }], sway: true },
  // Paper on a thread never hangs still: each heart turns a little to one side and back.
  { pieces: ".hearts-thread > i", paces: small.map((_, index) => ({ seconds: 5 + (index % 4) * 0.9, ahead: index * 1.9 })), frames: [{ transform: "rotateY(-52deg)" }, { transform: "rotateY(44deg)" }], sway: true },
  { pieces: ".hearts-large", paces: [{ seconds: 8, ahead: 4 }], frames: [{ rotate: "-1.6deg" }, { rotate: "1.6deg" }], sway: true },
];

/** Several paper hearts glued along the fold, so the leaves stand out from the thread. Or a single one with the star cut out. */
function Paper({ kind }: { kind: Kind }) {
  if (kind === "cut") return (
    <>
      <path d={HEART} fill={ROSE} />
      <path d={star(0, -10, 45)} className="hearts-window" stroke={BRASS} strokeWidth="6" />
    </>
  );
  const [light, middle, dark, deep] = LEAVES[kind];
  return (
    <>
      <path d={HEART} fill={middle} />
      <path d={HALF} fill={deep} />
      <path d={HEART} fill={light} transform="scale(.5 1)" />
      <path d={HALF} fill={dark} transform="scale(.5 1)" />
    </>
  );
}

export function HeartsScene() {
  return (
    <HolidayStage decoration="hearts" motion={motion}>
      <div className="hearts-hanging">
        {threads.map(({ x, hearts }) => (
          <span key={x} className="hearts-thread" style={vars({ "--x": `${x}px`, "--long": `${hearts[hearts.length - 1][0] + hearts[hearts.length - 1][1] / 2 + 12}px` })}>
            {hearts.map(([y, size, kind]) => (
              <i key={y} style={vars({ "--y": `${y}px`, "--size": `${size}px` })}><svg viewBox="-100 -100 200 200"><Paper kind={kind} /></svg></i>
            ))}
          </span>
        ))}
        <div className="hearts-large">
          <svg viewBox="-110 -138 220 262" width="233" height="278">
            <defs><clipPath id="hearts-edge"><path d={HEART} /></clipPath></defs>
            <path d="M0-138V-52M0 94V110" stroke={BRASS} strokeWidth="1.3" />
            <path d={HEART} pathLength="50" fill="none" stroke={ROSE} strokeWidth="12" strokeLinecap="round" strokeDasharray="0 1" />
            {/* Strokes along the outline, cut off at it, give an even border on the inside. */}
            <g clipPath="url(#hearts-edge)" fill="none" stroke={RED}>
              <path d={HEART} className="hearts-window" stroke="none" />
              <path d={SCREEN} strokeWidth="5" />
              <path d={HEART} strokeWidth="26" />
              <path d={HEART} stroke={BRASS} strokeWidth="15.4" />
              <path d={HEART} strokeWidth="12.6" />
            </g>
            <path d={star(0, -8, 23)} fill={RED} stroke={BRASS} strokeWidth="2.4" />
            <path d="M-9.2-17.2H9.2V1.2H-9.2zM0-21 13-8 0 5-13-8z" fill="none" stroke={BRASS} strokeWidth="1.8" />
            <circle cy="-52" r="3.4" fill={BRASS} />
            <circle cy="112" r="3.4" fill={BRASS} />
          </svg>
        </div>
      </div>
    </HolidayStage>
  );
}
