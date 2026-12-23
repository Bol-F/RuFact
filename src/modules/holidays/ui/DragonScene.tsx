"use client";

import { useEffect, useRef } from "react";
import { GirihStar } from "#src/shared/ui/GirihStar.tsx";
import { behind, dragonPath, place } from "./dragon-path.ts";
import { HolidayStage } from "./HolidayStage.tsx";

const RED = "#d5362c", DEEP = "#a3211c", GOLD = "#edc36a", CREAM = "#fbe6b4";
const PACE = 34;
const PLATES = 24, GAP = 14.5, NECK = 25;
const way = dragonPath(134, 84, 6);
/** How far round the head is in the still picture: over the star, looking right. */
const START = 0.8;

/** Body height from the neck to the tip of the tail. */
const girth = (plate: number) => {
  const part = plate / (PLATES - 1);
  return part < 0.3 ? 23 + part * 14 : 27.2 - (part - 0.3) ** 1.35 * 33;
};

function Plate({ index }: { index: number }) {
  const h = girth(index) / 2;
  const leg = index === 5 || index === 14;
  return (
    <svg viewBox="-30 -34 60 68" width="60" height="68">
      {leg ? (
        <g fill={RED} stroke={DEEP} strokeWidth=".8" strokeLinejoin="round">
          <path d={`M-9 ${h - 5}C-12 ${h + 6}-4 ${h + 7} 1 ${h + 9}C5 ${h + 11} 4 ${h + 14} 2 ${h + 16}C8 ${h + 15} 10 ${h + 10} 7 ${h + 6}C5 ${h + 2} 7 ${h - 2} 6 ${h - 5}Z`} />
          <path d={`M2 ${h + 15}l9 -2 -5 4 8 1 -8 2 4 4 -9 -3Z`} fill={GOLD} stroke="none" />
        </g>
      ) : null}
      <path d={`M-8 ${1 - h}C-8 ${-3 - h}-11 ${-6 - h}-16 ${-7 - h}C-9 ${-10 - h} 0 ${-8 - h} 5 ${1 - h}Z`} fill={GOLD} />
      <path d={`M-12 ${-h + 2}Q-10 ${-h} 0 ${-h}Q10 ${-h} 12 ${-h + 2}V${h - 2}Q10 ${h} 0 ${h}Q-10 ${h}-12 ${h - 2}Z`} fill={RED} />
      <path d={`M-12 ${h - h * 0.42}Q0 ${h - h * 0.3} 12 ${h - h * 0.42}V${h - 2}Q10 ${h} 0 ${h}Q-10 ${h}-12 ${h - 2}Z`} fill={CREAM} />
      <path d={`M0 ${h - h * 0.34}V${h}`} stroke={RED} strokeWidth="1.2" />
      {h > 5 ? <path d={`M3 ${-h * 0.72}a${h * 0.42} ${h * 0.42} 0 0 0 0 ${h * 0.84}M-4 ${-h * 0.42}a${h * 0.4} ${h * 0.4} 0 0 0 0 ${h * 0.8}`} fill="none" stroke={GOLD} strokeWidth="1.3" strokeLinecap="round" /> : null}
    </svg>
  );
}

function Tail() {
  return (
    <svg viewBox="-62 -34 68 68" width="68" height="68">
      <path d="M4-4C-10-5-20-16-40-20C-31-14-27-9-26-5C-38-10-48-8-60-2C-47-4-38-1-31 3C-42 4-49 10-54 19C-44 11-33 9-24 8C-26 12-31 17-38 22C-24 19-12 9 4 4Z" fill={GOLD} />
      <path d="M4-3C-8-3-16-8-26-12C-20-7-18-4-18-1C-26-3-34-2-41 0C-31 0-22 3-16 4C-18 7-21 10-25 13C-15 10-7 4 4 3Z" fill={RED} />
    </svg>
  );
}

function Head() {
  return (
    <svg viewBox="-46 -62 132 112" width="132" height="112">
      {/* Mane */}
      <path d="M14-14C2-24-14-30-34-28C-22-24-16-20-13-16C-24-18-34-15-43-8C-30-9-22-6-16-2C-26 0-34 6-38 16C-28 8-20 6-12 6C-18 11-21 18-20 27C-13 17-4 13 8 14Z" fill={GOLD} />
      <path d="M14-12C4-19-6-23-20-22C-12-18-8-15-6-12C-14-12-20-9-26-4C-17-5-11-3-7 0C-14 3-18 8-20 14C-13 9-6 8 0 8L12 12Z" fill={DEEP} />
      {/* Antlers */}
      <path d="M15-20C10-33 1-42-14-48M4-39C6-46 5-52 2-58M-5-44C-10-43-15-40-19-36M24-22C24-34 18-45 8-52M20-39C25-43 27-49 27-55" fill="none" stroke={CREAM} strokeWidth="3.4" strokeLinecap="round" />
      {/* Lower jaw, tongue, upper head */}
      <path d="M8 4C16 9 26 10 36 12C46 14 54 14 60 9C61 16 56 21 47 22C34 24 18 23 4 14Z" fill={RED} stroke={DEEP} strokeWidth="1" />
      <path d="M24 9C36 8 46 5 56 6C62 7 66 4 67 1C70 7 66 12 58 12C46 12 36 13 24 9Z" fill="#f59a86" />
      <path d="M-4-12C2-20 12-26 23-25C31-24 35-18 42-17C49-16 53-23 61-22C69-21 73-14 72-7C71-1 66 2 60 1C56 0 54-2 50-1C42 1 34 3 27 5C16 8 4 12-4 12Z" fill={RED} stroke={DEEP} strokeWidth="1" />
      {/* Teeth */}
      <path d="M58 1l2 7 4-7ZM48 0l1 5 4-6ZM40 2l1 4 3-5ZM50 13l3-6 2 6Z" fill="#fff7e4" />
      {/* Nose, brow, cheek */}
      <path d="M58-15C62-18 67-16 67-12C65-13 62-13 60-11" fill="none" stroke={GOLD} strokeWidth="2" strokeLinecap="round" />
      <path d="M14-20C22-29 34-27 40-19C33-22 26-21 21-17Z" fill={GOLD} />
      <path d="M2-6C8-2 12 2 12 8M9-9C15-5 19-1 19 5" fill="none" stroke={GOLD} strokeWidth="1.8" strokeLinecap="round" />
      <path d="M40-10C44-8 48-8 52-10M43-5C46-4 49-4 52-6" fill="none" stroke={GOLD} strokeWidth="1.4" strokeLinecap="round" />
      {/* Eye */}
      <circle cx="28" cy="-13" r="6.2" fill="#fff7e4" />
      <circle cx="30" cy="-12.6" r="3.2" fill="#1c0f10" />
      <circle cx="31.2" cy="-14" r="1" fill="#fff" />
      {/* Whiskers and beard */}
      <path d="M66-3C76-2 82-10 80-20C79-26 74-28 71-25M62 2C72 6 76 16 70 26C67 31 61 31 60 27" fill="none" stroke={GOLD} strokeWidth="2.2" strokeLinecap="round" />
      <path d="M46 21C44 30 38 37 28 41C31 35 31 30 30 24C27 31 21 35 13 37C17 31 18 26 18 21Z" fill={GOLD} />
    </svg>
  );
}

function Lantern({ side }: { side: "left" | "right" }) {
  return (
    <svg className="holiday-lantern" data-side={side} viewBox="0 0 80 190" width="80" height="190">
      <path d="M40 0V62M40 128V136" stroke={GOLD} strokeWidth="1.6" />
      <ellipse cx="40" cy="95" rx="36" ry="30" fill={RED} />
      <path d="M40 65V125M40 65C18 70 18 120 40 125C62 120 62 70 40 65M40 65C2 74 2 116 40 125C78 116 78 74 40 65" fill="none" stroke={DEEP} strokeWidth="1.4" />
      <path d="M27 60h26v6H27zM27 124h26v6H27z" fill={GOLD} />
      <path d="M31 136h18v5H31zM33 141v34M36.5 141v40M40 141v44M43.5 141v40M47 141v34" fill={GOLD} stroke={GOLD} strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}

export function DragonScene() {
  const dragon = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const parts = [...dragon.current?.children ?? []] as HTMLElement[];
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)");
    const frames = way.steps.map(step => ({ transform: place(step) }));
    const duration = way.length / PACE * 1000;
    let running: Animation[] = [];
    const update = () => {
      for (const animation of running) animation.cancel();
      // Every part walks the same way; only the head start differs. The browser moves them without this thread.
      running = calm.matches ? [] : parts.map(part =>
        part.animate(frames, { duration, iterations: Infinity, delay: (Number(part.dataset.behind) / way.length - START - 1) * duration }));
    };
    update();
    calm.addEventListener("change", update);
    return () => { calm.removeEventListener("change", update); for (const animation of running) animation.cancel(); };
  }, []);

  const part = (distance: number) => ({ "data-behind": distance, style: { transform: place(behind(way.steps, way.length, START, distance)) } });
  return (
    <HolidayStage decoration="dragon">
      <Lantern side="left" />
      <Lantern side="right" />
      <div className="holiday-pearl">
        <GirihStar ring />
        <div ref={dragon} className="holiday-dragon">
          <i data-part="tail" {...part(NECK + (PLATES - 1) * GAP + 8)}><Tail /></i>
          {Array.from({ length: PLATES }, (_, index) => PLATES - 1 - index).map(index => <i key={index} {...part(NECK + index * GAP)}><Plate index={index} /></i>)}
          <i data-part="head" {...part(0)}><Head /></i>
        </div>
      </div>
    </HolidayStage>
  );
}
