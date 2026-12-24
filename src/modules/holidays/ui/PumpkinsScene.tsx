"use client";

import { HolidayStage, vars } from "./HolidayStage.tsx";
import type { Motion } from "./motion.ts";
import "./pumpkins.css";

const EDGE = "#7a3011", STEM = "#a8925c", WOOD = "#5b4f2d", VINE = "#8d9a62";
type Tones = readonly [string, string, string, string];
const ORANGE: Tones = ["#b9551c", "#cb6821", "#d97929", "#e58a35"];
const RUST: Tones = ["#87391a", "#99451e", "#a95123", "#b65d2a"];
const CREAM: Tones = ["#bd9d66", "#d0b47f", "#e0ca9a", "#ecdab3"];

/** Bats far off: place, size and lean. */
const bats = [[-222, -214, 0.62, -10], [-98, -237, 0.4, 8], [146, -222, 0.5, 12]];
const motion: Motion[] = [
  { pieces: ".pumpkins-flame", paces: [{ seconds: 2.6, ahead: 0 }], frames: [{ scale: "1 .92", rotate: "-2deg" }, { scale: "1.04 1.06", rotate: "2deg" }], sway: true },
  { pieces: ".pumpkins-bat", paces: bats.map((_, index) => ({ seconds: 11 + index * 2, ahead: index * 5 })), frames: [{ translate: "-16px 6px" }, { translate: "4px -7px" }, { translate: "18px 4px" }], sway: true },
  { pieces: ".pumpkins-bat > i", paces: bats.map((_, index) => ({ seconds: 1.9 + index * 0.2, ahead: index * 0.7 })), frames: [{ transform: "scale(1, 1)" }, { transform: "scale(.76, 1.08)" }], sway: true },
];

/** The outline of two squares turned by 45 degrees, the site's star, with its tips at the given distance. */
const star = (size: number) => `M${Array.from({ length: 16 }, (_, index) => {
  const turn = index * Math.PI / 8, far = index % 2 ? size * 0.7654 : size;
  return `${(Math.sin(turn) * far).toFixed(1)} ${(-Math.cos(turn) * far).toFixed(1)}`;
}).join("L")}Z`;

/** A pumpkin stands on 0. Its ribs are shells laid on each other, the widest first, so every inner one leaves a rib of the outer one free. */
function Pumpkin({ x, wide, high, turn, tones, edge = EDGE }: { x: number; wide: number; high: number; turn: number; tones: Tones; edge?: string }) {
  /** Both edges of a shell, from the hollow round the stem to the foot. */
  const edges = (part: number, crown: number, foot: number) => ([-1, 1] as const).map(way => {
    const at = (share: number) => (turn * (1 - part) + way * wide * part * share).toFixed(1);
    return `M${turn} ${-high * 0.86}C${at(0.34)} ${-high * crown * 1.02} ${at(0.98)} ${-high * crown} ${at(1)} ${-high * 0.5}C${at(1.02)} ${-high * 0.17} ${at(0.76)} ${-high * foot} ${at(0.3)} ${-high * foot}`;
  });
  return (
    <g transform={`translate(${x} 0)`} fill="none" stroke={edge} strokeWidth="1.3" strokeLinecap="round">
      <path d={`M${turn - wide * 0.4} ${-high * 0.8}C${turn - wide * 0.36} ${-high * 1.06} ${turn - 3} ${-high * 1.06} ${turn} ${-high * 0.92}C${turn + 3} ${-high * 1.06} ${turn + wide * 0.36} ${-high * 1.06} ${turn + wide * 0.4} ${-high * 0.8}`} fill={tones[0]} />
      {[[1, 0.95, 0.07], [0.8, 1.02, 0.025], [0.52, 1.07, 0], [0.2, 1.05, 0]].map(([part, crown, foot], index) => (
        <g key={part}>
          <path d={edges(part, crown, foot).map(line => `${line}L${turn} 0Z`).join("")} fill={tones[index]} stroke="none" />
          <path d={edges(part, crown, foot).join("")} />
          {index < 3 ? <path d={edges(part * [0.905, 0.84, 0.72][index], crown * 0.985, foot + 0.03).join("")} stroke={tones[3]} strokeWidth="1.5" strokeDasharray="1 6" opacity=".8" /> : null}
        </g>
      ))}
    </g>
  );
}

/** The stem flares into the hollow and ends in a cut. */
const Stem = ({ at, size }: { at: string; size: number }) => (
  <g transform={`translate(${at}) scale(${size})`} stroke={WOOD} strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round">
    <path d="M-19 8C-10 4-8-10-9-22C-10-32-15-38-21-42L-10-52C0-46 7-36 8-22C9-8 12 3 20 8C15 9 12 7 9 4C8 9 4 11 1 6C-2 11-7 10-9 5C-12 9-16 10-19 8Z" fill={STEM} />
    <path d="M-10 4C-3-6-3-20-5-28C-7-36-11-41-15-45M1 5C2-8 3-20 0-30C-2-38-7-44-12-48M9 3C6-6 7-18 4-28" fill="none" />
    <path d="M-21-42C-22-46-14-53-10-52C-8-49-17-41-21-42Z" fill="#dcc48d" />
  </g>
);

const Leaf = ({ at }: { at: string }) => (
  <g transform={at} strokeLinecap="round" strokeLinejoin="round">
    <path d="M0 0C-3 8-13 14-25 11C-33 10-40 4-43-5L-37-11C-45-15-51-24-52-35C-45-42-36-44-28-41L-23-37C-22-51-12-63 0-72C12-63 22-51 23-37L28-41C36-44 45-42 52-35C51-24 45-15 37-11L43-5C40 4 33 10 25 11C13 14 3 8 0 0Z" fill="#5c7048" stroke="#33422b" strokeWidth="1.2" />
    <path d="M0 0V-62M0-2C-14-10-32-22-46-33M0-2C14-10 32-22 46-33M0-1C-10 1-24 0-36-3M0-1C10 1 24 0 36-3M0-22-14-37M0-22 14-37M0-39-9-50M0-39 9-50M-16-12-20-28M16-12 20-28M-27-19-38-17M27-19 38-17" fill="none" stroke="#a3b17f" strokeWidth="1.2" />
  </g>
);

export function PumpkinsScene() {
  return (
    <HolidayStage decoration="pumpkins" motion={motion}>
      <div className="pumpkins">
        {bats.map(([x, y, size, lean]) => (
          <span key={x} className="pumpkins-bat" style={vars({ "--x": `${x}px`, "--y": `${y}px`, "--size": size, "--lean": `${lean}deg` })}>
            <i>
              <svg viewBox="-54 -24 108 48" width="108" height="48">
                {[1, -1].map(way => (
                  <g key={way} transform={`scale(${way} 1)`}>
                    <path d="M-.4-7 2.5-8 5-14 7.5-6C10-3 14-7 21-17L22.5-20 24.5-17.5C37-17 47-9 51 4C45-2 38-2 34 7C29 0 23 1 20 11C16 5 11 6 8 11C6 15 3 17-.4 20Z" fill="#687aa1" />
                    <path d="M22-16C28-10 32-2 34 5M22-16C22-8 21 0 20 9" fill="none" stroke="#12223d" strokeWidth="1.3" />
                  </g>
                ))}
              </svg>
            </i>
          </span>
        ))}
        <svg viewBox="-260 -260 520 260" width="520" height="260">
          <Pumpkin x={152} wide={78} high={104} turn={9} tones={RUST} />
          <Stem at="161 -92" size={0.72} />
          <Pumpkin x={12} wide={112} high={158} turn={-8} tones={ORANGE} />
          <g fill="none" stroke={VINE} strokeLinecap="round">
            <path d="M-6-178C-34-214-84-206-102-168" strokeWidth="3.4" />
            <path d="M-60-200c-4-14 4-24 14-24a9 9 0 0 1 0 18a6 6 0 0 1 0-12a3.5 3.5 0 0 1 0 7M-102-172C-106-196-118-212-138-212a10 10 0 0 0 0 20a7.5 7.5 0 0 0 0-15a5 5 0 0 0 0 10a2.6 2.6 0 0 0 0-5" strokeWidth="1.8" />
          </g>
          <Stem at="4 -138" size={1} />
          <Leaf at="translate(-104 -164) rotate(-136) scale(.78)" />
          <Pumpkin x={-140} wide={58} high={58} turn={-6} tones={CREAM} edge="#8a6c3c" />
          <Stem at="-146 -51" size={0.56} />
          <Leaf at="translate(82 -27) rotate(74) scale(.54)" />
          <path d={star(37)} transform="translate(8 -76)" fill={EDGE} />
          <path d={star(33)} transform="translate(9.5 -74.5)" fill="#f3b049" />
          <path d="M2.5-59h14v9l-7 7-7-7Z" fill="#fbe3b4" />
          <path d={[[50, 21], [50, -21], [67, 0]].map(([across, down]) => [8 - across, 8 + across].map(at => `M${at} ${down - 81}l4 5-4 5-4-5Z`).join("")).join("")} fill="#f3b049" stroke={EDGE} strokeWidth="1.6" />
        </svg>
        <span className="pumpkins-flame">
          <svg viewBox="-10 -32 20 32" width="20" height="32"><path d="M1-31C1-22 8-17 8-9.5A8 8.5 0 0 1-8-9.5C-8-17 0-20 1-31Z" fill="#fff4d2" /><path d="M0 0V-8" stroke="#8a4a1c" strokeWidth="1.6" /></svg>
        </span>
      </div>
    </HolidayStage>
  );
}
