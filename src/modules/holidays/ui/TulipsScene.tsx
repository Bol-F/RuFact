"use client";

import { HolidayStage } from "./HolidayStage.tsx";
import type { Motion } from "./motion.ts";
import "./tulips.css";

const EDGE = "#efc86e", LIGHT = "#ea6a34", WARM = "#e2592c", RED = "#cf3b22", DEEP = "#b3271d", VEIN = "#9c2016";

/** The wild tulip of the Tian Shan from three sides. Each tepal is laid like an inlay: yellow edge, orange, red flame. */
const FLOWERS = {
  open: { tepals: [
    ["M-16-30C-33-56-32-80-22-101C-10-88-1-70 1-34ZM14-30C32-54 32-82 17-103C6-89 0-70 0-34Z", EDGE], ["M-15-30C-29-56-29-78-22-95C-12-82-3-68-1-34ZM13-30C28-54 28-80 17-97C8-85 3-68 3-34Z", DEEP],
    ["M0 0C-26-3-40-24-37-48C-36-64-41-77-53-87C-36-85-23-74-18-55C-12-34-4-14 0 0ZM0 0C28-3 42-22 38-47C36-62 43-73 58-77C43-85 26-76 19-56C12-34 4-14 0 0Z", EDGE],
    ["M-1-1C-24-5-37-24-35-47C-34-62-38-74-46-83C-34-80-24-71-19-54C-13-34-5-14-1-1ZM1-1C26-5 39-23 36-46C34-61 39-71 50-76C39-79 27-72 21-55C14-34 5-14 1-1Z", WARM],
    ["M-4-4C-22-12-31-28-30-48C-29-59-32-68-37-75C-28-70-23-62-21-50C-17-32-9-16-4-4ZM5-4C23-12 33-28 31-47C30-58 33-66 39-71C31-70 26-62 23-50C18-32 10-16 5-4Z", RED],
    ["M0 1C-17 0-28-17-27-38C-26-57-12-68-6-93C3-75 20-63 24-42C27-21 17-1 0 1Z", EDGE], ["M0 0C-15-2-25-17-24-37C-23-54-11-65-5-85C3-70 17-60 21-41C24-21 15-2 0 0Z", LIGHT], ["M0-1C-13-8-18-22-17-37C-16-49-8-58-4-72C2-60 12-52 15-40C17-24 11-8 0-1Z", RED],
  ], veins: "M0-3C-4-22-6-42-4-66M-2-6C-10-20-13-36-10-50M2-6C8-20 10-34 7-51" },
  turned: { tepals: [
    ["M-10-30C-18-62-10-86 2-106C14-86 20-62 12-30Z", EDGE], ["M-9-30C-15-62-8-84 2-100C12-84 17-62 11-30Z", DEEP],
    ["M-4-2C-30-8-42-30-40-52C-40-66-46-76-58-82C-42-84-30-78-22-62ZM4-2C30-8 43-30 40-52C40-68 47-80 57-90C41-88 30-80 22-62Z", EDGE], ["M-6-4C-28-10-39-31-37-52C-37-65-42-74-51-79C-39-80-30-74-23-60ZM6-4C28-10 40-31 37-52C37-66 43-77 50-85C39-83 30-75 23-60Z", RED],
    ["M0 0C-24 0-37-20-34-45C-32-63-21-72-19-95C-7-80 9-66 10-44C11-24 7-8 0 0Z", EDGE], ["M-1-1C-22-2-34-20-31-44C-29-61-19-70-17-87C-7-75 6-63 7-44C8-24 5-9-1-1Z", LIGHT], ["M-2-3C-18-6-27-22-25-41C-23-54-16-62-14-73C-7-62 0-54 1-41C2-25 2-11-2-3Z", RED],
    ["M0 1C-8-10-11-26-8-44C-4-64 14-72 20-97C26-80 36-66 36-45C36-20 22 1 0 1Z", EDGE], ["M1 0C-5-11-8-26-5-43C-2-61 13-70 20-88C25-75 33-62 33-44C33-20 20-1 1 0Z", LIGHT], ["M3-3C-1-13-2-27 1-41C4-54 13-62 19-74C22-63 27-54 27-41C27-22 18-7 3-3Z", RED],
  ], veins: "M-13-20C-17-34-18-50-15-64M5-6C14-22 18-44 18-66M4-9C4-24 6-36 10-50M8-7C19-17 23-30 23-46" },
  young: { tepals: [
    ["M-12-30C-20-60-14-84-5-102C4-88 8-70 4-30Z", EDGE], ["M-10-30C-17-60-12-82-5-96C1-84 5-70 2-30Z", DEEP],
    ["M0 0C-20-2-32-20-30-44C-29-62-24-74-27-93C-12-80-3-62 0-36ZM0 0C20-2 32-20 30-44C29-64 24-76 26-97C12-82 3-62 0-36Z", EDGE], ["M-1-2C-19-4-29-21-27-44C-26-61-21-72-23-86C-12-75-4-60-2-36ZM1-2C19-4 29-21 27-44C26-63 21-74 22-89C12-77 4-60 2-36Z", RED],
    ["M0 1C-17 0-25-18-23-38C-21-56-8-66 1-86C9-66 21-56 23-38C25-18 17 0 0 1Z", EDGE], ["M0 0C-15-2-22-18-20-37C-18-54-7-63 1-79C8-63 18-54 20-37C22-18 15-2 0 0Z", LIGHT], ["M0-2C-11-8-15-22-13-36C-11-48-4-56 1-67C6-56 12-48 13-36C15-22 11-8 0-2Z", RED],
  ], veins: "M0-4C-2-22-2-42 1-60M-2-7C-8-20-10-32-7-46M2-7C8-20 10-32 8-46" },
} as const;

/** The streaks that give the leaf its mottled look, from the foot to the tip: start and end of each. */
const STREAKS = [
  [-12, -14, -24, -28], [-26, -26, -37, -43], [-22, -38, -31, -56], [-38, -50, -46, -71], [-36, -66, -43, -84], [-53, -96, -64, -117],
  [-2, -14, -5, -34], [-9, -34, -17, -55], [-1, -42, -4, -63], [-19, -58, -27, -77], [-10, -68, -15, -86], [-28, -84, -38, -102], [-21, -94, -30, -110], [-44, -112, -60, -128],
].map(([x, y, toX, toY]) => `M${x} ${y}Q${(x + toX) / 2 - 3} ${(y + toY) / 2 + 1.5} ${toX} ${toY}Q${(x + toX) / 2 + 3} ${(y + toY) / 2 - 1.5} ${x} ${y}Z`).join("");

/** The mountains it grows in, far behind. */
const RIDGE = "M-350 4-304-14-276-18-244-42-222-50-206-72-190-80-160-124-150-128-128-160-116-142-104-138-84-108-64-102-44-78-24-86 4-112 16-108 44-134 58-122 72-124 104-92 128-84 150-96 186-118 200-114 226-142 240-128 252-126 284-88 312-72 340-44 372-30 420 4";

type Leaf = readonly [turn: number, wide: number, high: number];
/** From the back to the front: place in the clump, height and lean of the stem, flower and its size, leaves at the foot. */
const plants: { x: number; high: number; lean: number; flower: keyof typeof FLOWERS; size: number; leaves: Leaf[] }[] = [
  { x: 40, high: 204, lean: 16, flower: "young", size: 0.76, leaves: [[10, -0.75, 0.95]] },
  { x: -52, high: 172, lean: -30, flower: "turned", size: 0.8, leaves: [[6, 0.75, 0.96]] },
  { x: 100, high: 148, lean: 40, flower: "turned", size: 0.72, leaves: [[-6, -0.9, 0.76]] },
  { x: -112, high: 98, lean: -42, flower: "young", size: 0.66, leaves: [[4, 1, 0.62], [-14, -0.5, 0.6]] },
  { x: 150, high: 74, lean: 34, flower: "young", size: 0.52, leaves: [[16, 0.5, 0.56], [-10, -0.8, 0.5]] },
  { x: 0, high: 118, lean: -3, flower: "open", size: 0.92, leaves: [[14, 0.8, 0.72], [-8, -0.85, 0.62]] },
];
const motion: Motion[] = [
  { pieces: ".tulips-plant", paces: plants.map((_, index) => ({ seconds: 6.5 + index * 0.7, ahead: index * 2.3 })), frames: [{ rotate: "-1.6deg" }, { rotate: "1.8deg" }], sway: true },
  { pieces: ".tulips-plant > i", paces: plants.map((_, index) => ({ seconds: 5 + index * 0.6, ahead: index * 1.7 })), frames: [{ rotate: "-2.5deg" }, { rotate: "2.5deg" }], sway: true },
];

export function TulipsScene() {
  return (
    <HolidayStage decoration="tulips" motion={motion}>
      <svg className="holiday-shapes">
        <symbol id="tulips-leaf" viewBox="-100 -156 110 156">
          <path d="M0 0C-34-14-56-42-55-74C-54-90-64-98-66-112C-68-128-80-140-98-150C-70-140-48-116-38-88C-28-58-12-28 0 0Z" fill="#86a891" />
          <path d="M0 0C-12-28-28-58-38-88C-48-116-70-140-98-150C-62-154-38-136-28-114C-23-101-9-96-4-78C3-50 6-24 0 0Z" fill="#5f8470" />
          <path d={STREAKS} fill="#4d3140" opacity=".78" />
          <path d="M0 0C-12-28-28-58-38-88C-48-116-70-140-98-150" fill="none" stroke="#cddbb6" strokeWidth="1.4" />
        </symbol>
      </svg>
      <div className="tulips-ground">
        <div className="tulips-clump">
          <svg className="tulips-ridge" stroke="#c6a867" strokeLinejoin="round">
            <path d={RIDGE} fill="#fff" fillOpacity=".04" strokeOpacity=".5" />
            <path d="M-147-132-139-121-133-131-126-117-119-129-113-123-108-139M203-117 211-107 217-118 225-105 232-117 239-129M-190-80-182-62-187-50M-104-138-98-116-104-98M186-118 180-100 186-86M252-126 258-104 252-90" fill="none" strokeOpacity=".36" />
          </svg>
          {plants.map(({ x, high, lean, flower, size, leaves }) => (
            <span key={x} className="tulips-plant" style={{ left: x }}>
              <svg>
                <path d={`M0 6Q${-lean * 0.2} ${-high * 0.6} ${lean} ${-high}`} fill="none" stroke="#7f9c78" strokeWidth="4.6" />
                <path d={`M-.8 6Q${-lean * 0.2 - 0.8} ${-high * 0.6} ${lean - 0.8} ${-high}`} fill="none" stroke="#b9c99a" strokeWidth="1.2" />
                {leaves.map(([turn, wide, tall]) => <use key={turn} href="#tulips-leaf" x="-100" y="-156" width="110" height="156" transform={`translate(0 6) rotate(${turn}) scale(${wide} ${tall})`} />)}
              </svg>
              <i style={{ left: lean, top: -high }}>
                <svg>
                  <g transform={`rotate(${(Math.atan2(lean * 1.2, high * 0.4) * 57.3).toFixed(1)}) scale(${size})`}>
                    {FLOWERS[flower].tepals.map(([d, fill]) => <path key={d} d={d} fill={fill} />)}
                    <path d={FLOWERS[flower].veins} fill="none" stroke={VEIN} strokeLinecap="round" />
                  </g>
                </svg>
              </i>
            </span>
          ))}
        </div>
      </div>
    </HolidayStage>
  );
}
