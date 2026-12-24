"use client";

import { HolidayStage } from "./HolidayStage.tsx";
import type { Motion } from "./motion.ts";
import "./storks.css";

const RED = "#d5432f", WHITE = "#faf6ee", BLACK = "#0a0f1a", LINE = "#cbb27c";

/** A feather: where it grows from the arm (x, y), the direction it points, its length and half its width. */
type Feather = readonly number[];
/** The black flight feathers, the white rows that cover their roots, and the smooth front edge of the arm. */
interface Wing { flight: readonly Feather[]; coverts?: readonly Feather[]; arm: string }

/** The wings of the near stork, seen from its left side and a little from the front. Each starts at the shoulder, 0 0. */
const farWing: Wing = {
  flight: [[-81, -102, -141, 66, 3.1], [-80, -99, -132, 63, 3.7], [-79, -96, -121, 57, 4.5], [-77, -92, -106, 49, 5.4], [-75, -89, -88, 44, 6.3], [-72, -86, -69, 41, 6.7], [-69, -83, -51, 41, 6.7],
    [-65, -79, -37, 41, 6.5], [-61, -75, -27, 39, 6.6], [-54, -71, -24, 40, 6.5], [-48, -67, -21, 41, 6.4], [-39, -61, -18, 42, 6.4], [-31, -55, -16, 43, 6.4], [-23, -48, -13, 43, 6.3],
    [-18, -41, -10, 44, 6.3], [-12, -33, -7, 44, 6.3], [-9, -26, -5, 44, 6.3], [-5, -19, -2, 45, 6.3]],
  coverts: [[-75, -85, -23, 19, 6.5], [-69, -78, -20, 22, 6.4], [-61, -73, -18, 23, 6.4], [-52, -67, -16, 24, 6.4], [-43, -61, -14, 24, 6.4], [-34, -55, -12, 24, 6.4], [-27, -48, -11, 25, 6.5],
    [-22, -41, -10, 25, 6.5], [-18, -34, -9, 25, 6.6], [-13, -26, -9, 25, 6.7], [-8, -19, -9, 25, 6.8], [-76, -78, -23, 18, 7.3], [-67, -71, -20, 19, 7.2], [-57, -65, -17, 20, 7.2],
    [-47, -58, -14, 20, 7.2], [-37, -51, -12, 21, 7.2], [-31, -43, -11, 21, 7.3], [-25, -35, -10, 21, 7.3], [-20, -26, -9, 21, 7.4], [-14, -18, -9, 21, 7.6]],
  arm: "M-19.2 -5.3C-20.2 -8 -21.1 -14.6 -25.4 -21.8C-29.7 -29 -38.5 -41 -44.9 -48.4C-51.4 -55.9 -59.2 -61.7 -64.1 -66.4C-69 -71.1 -71.6 -72.8 -74.4 -76.5C-77.3 -80.1 -79.5 -84.4 -80.9 -88.3C-82.4 -92.3 -82.7 -98.2 -83.1 -100.2L-74.8 -93.9C-73.4 -91.8 -70 -85.3 -66.1 -81.1C-62.3 -76.8 -57 -73.2 -51.6 -68.4C-46.2 -63.5 -39.9 -58.2 -33.7 -52C-27.4 -45.8 -21 -38.2 -14.2 -31.1C-7.4 -24 3.7 -13.1 7.3 -9.4Z",
};
const nearWing: Wing = {
  flight: [[61, -101, -46, 66, 3.3], [56, -97, -38, 83, 3], [51, -94, -32, 92, 2.9], [47, -90, -27, 93, 3], [43, -87, -23, 89, 3.1], [39, -83, -18, 81, 3.4], [37, -79, -13, 70, 3.8],
    [34, -74, -8, 57, 4.4], [33, -70, -7, 55, 4.6], [33, -65, -5, 53, 4.7], [31, -58, -3, 52, 4.9], [30, -51, -2, 50, 5.1], [27, -45, 0, 48, 5.3], [23, -38, 3, 46, 5.5], [19, -31, 5, 45, 5.8],
    [14, -24, 7, 43, 6], [9, -18, 10, 42, 6.2]],
  coverts: [[37, -85, -6, 26, 4.6], [32, -78, -4, 28, 4.8], [30, -72, -3, 28, 5], [29, -66, -2, 28, 5.2], [28, -59, 0, 27, 5.3], [27, -52, 1, 27, 5.5], [24, -45, 2, 27, 5.6], [19, -39, 3, 27, 5.7],
    [15, -32, 3, 26, 5.8], [10, -25, 3, 26, 5.9], [6, -18, 4, 26, 6], [26, -79, -6, 24, 5.2], [23, -72, -4, 24, 5.5], [22, -65, -2, 24, 5.7], [21, -57, -1, 23, 5.9], [20, -49, 1, 23, 6.1],
    [15, -42, 2, 23, 6.3], [9, -34, 3, 22, 6.5], [4, -26, 3, 22, 6.6], [-1, -19, 4, 22, 6.7]],
  arm: "M-18.6 -9.5C-16.5 -11.9 -10.7 -17.3 -5.9 -23.9C-1.2 -30.6 5.7 -41.9 9.7 -49.2C13.8 -56.5 15.8 -62.8 18.3 -67.6C20.8 -72.3 21.4 -74.3 24.7 -77.9C28 -81.4 32.9 -85.4 38.2 -88.9C43.5 -92.5 53.7 -97.6 56.7 -99.4L52.4 -92.4C50.1 -90.4 42 -84.3 38.5 -80C35 -75.7 33.8 -71.8 31.4 -66.7C29 -61.7 26.7 -56.1 23.9 -49.9C21.1 -43.7 17.1 -36.3 14.7 -29.3C12.2 -22.3 10.1 -11.3 9.2 -7.7Z",
};
/** The small storks far away: one gliding on level wings, one with its wings raised. Far wing first. */
const small: Record<"glide" | "rise", readonly Wing[]> = {
  glide: [
    { flight: [[-25, -28, -147, 20, 2.2], [-24, -26, -128, 18, 2.2], [-23, -24, -98, 14, 2.2], [-21, -22, -65, 13, 2.2], [-19, -20, -41, 12, 2.2], [-14, -18, -33, 12, 2.2], [-8, -14, -27, 12, 2.2], [-4, -10, -20, 12, 2.2], [-2, -5, -13, 12, 2.2]], arm: "M-5 -0.2C-6.4 -2.3 -10.4 -9.2 -13.3 -12.5C-16.2 -15.8 -20.3 -17.6 -22.4 -20C-24.6 -22.3 -25.6 -25.4 -26.2 -26.5L-19.9 -24.7C-18.5 -24.2 -14.3 -23.1 -11.3 -21.4C-8.3 -19.7 -4.6 -17.1 -1.9 -14.4C0.9 -11.8 4 -6.9 5.2 -5.3Z" },
    { flight: [[26, 5, 31, 20, 2.2], [23, 4, 18, 26, 2.2], [21, 3, 7, 26, 2.2], [19, 3, -4, 22, 2.2], [16, 2, -12, 16, 2.2], [15, 0, -16, 15, 2.2], [12, -1, -19, 14, 2.2], [8, -2, -21, 12, 2.2], [4, -2, -23, 11, 2.2]], arm: "M-4.2 0.3C-2.3 0.3 4.3 0 7.4 0.4C10.6 0.9 11.8 2.3 14.5 3.1C17.3 3.8 22.3 4.4 23.9 4.7L23.1 2.1C22.8 1.6 22.6 -0.1 21.3 -1.1C20.1 -2 17.9 -3.1 15.6 -3.6C13.3 -4 8.8 -3.9 7.5 -3.9Z" },
  ],
  rise: [
    { flight: [[-20, -31, -135, 19, 2.2], [-19, -29, -114, 16, 2.2], [-19, -27, -80, 13, 2.2], [-17, -25, -44, 12, 2.2], [-15, -23, -21, 12, 2.2], [-11, -20, -15, 12, 2.2], [-6, -15, -9, 13, 2.2], [-3, -10, -3, 13, 2.2], [-1, -6, 3, 13, 2.2]], arm: "M-5.7 -2C-6.7 -4.1 -9.4 -11.1 -11.6 -14.7C-13.9 -18.2 -17.5 -20.8 -19.1 -23.3C-20.7 -25.8 -20.8 -28.6 -21.1 -29.7L-15.3 -26.6C-14 -25.8 -10.1 -23.9 -7.4 -21.7C-4.8 -19.5 -1.7 -16.4 0.5 -13.4C2.7 -10.5 4.9 -5.4 5.8 -3.8Z" },
    { flight: [[18, -24, -29, 17, 2.2], [15, -22, -22, 25, 2.2], [13, -21, -19, 26, 2.2], [11, -20, -16, 22, 2.2], [10, -18, -11, 16, 2.2], [9, -16, -9, 15, 2.2], [8, -12, -7, 14, 2.2], [6, -9, -3, 13, 2.2], [3, -5, 2, 12, 2.2]], arm: "M-5.2 -1.9C-3.8 -3.6 0.7 -9.3 2.8 -12C4.9 -14.8 5.2 -16.6 7.3 -18.5C9.4 -20.3 14 -22.3 15.3 -23.1L15.7 -21C15.7 -20.4 16.2 -19.1 15.7 -17.5C15.2 -15.9 14 -13.6 12.6 -11.2C11.2 -8.9 8.2 -4.8 7.4 -3.5Z" },
  ],
};

/** The flock: pose, distance from the near stork, size. */
const flock = [
  { pose: "glide", x: -236, y: -62, size: 0.74, seconds: 27 },
  { pose: "rise", x: -184, y: -96, size: 0.5, seconds: 31 },
  { pose: "rise", x: 176, y: -10, size: 0.64, seconds: 23 },
] as const;

const motion: Motion[] = [
  { pieces: ".storks-near", paces: [{ seconds: 15, ahead: 6 }], frames: [{ translate: "9px 4px" }, { translate: "-9px -4px" }], sway: true },
  // Both wings rise and sink together, by a few degrees, as on a long glide.
  { pieces: ".storks-near > [data-wing=far]", paces: [{ seconds: 8, ahead: 4 }], frames: [{ rotate: "-2.4deg" }, { rotate: "2deg" }], sway: true },
  { pieces: ".storks-near > [data-wing=near]", paces: [{ seconds: 8, ahead: 4 }], frames: [{ rotate: "2.4deg" }, { rotate: "-2deg" }], sway: true },
  { pieces: ".storks-flock > i", paces: flock.map(({ seconds }, index) => ({ seconds, ahead: seconds * (0.3 + index * 0.2) })), frames: [{ translate: "14px 5px" }, { translate: "-14px -5px" }], sway: true },
];

function Feathers({ list }: { list: readonly Feather[] }) {
  return list.map(([x, y, turn, length, width], index) => (
    <path key={index} transform={`translate(${x} ${y}) rotate(${turn})`} d={`M0 0C${length * 0.2} ${-width} ${length * 0.86} ${width * -1.15} ${length} 0C${length * 0.86} ${width * 1.15} ${length * 0.2} ${width} 0 0Z`} />
  ));
}

function WingShape({ wing, white = WHITE, line = 0.8 }: { wing: Wing; white?: string; line?: number }) {
  return (
    <>
      <g fill={BLACK} stroke="#bf9f60" strokeWidth={line}><Feathers list={wing.flight} /></g>
      {wing.coverts ? <g fill={white} stroke={LINE} strokeWidth={line}><Feathers list={wing.coverts} /></g> : null}
      <path d={wing.arm} fill={white} />
    </>
  );
}

function Body() {
  return (
    <svg viewBox="-150 -30 280 60" width="280" height="60">
      {/* Legs, held straight behind the tail */}
      <g fill="none" stroke="#a52a21" strokeLinecap="round" strokeLinejoin="round">
        <path d="M28 6L68 9.5L110 14.5" strokeWidth="2.2" /><path d="M109 14.5L125 15.5M109 14.5L124 18" strokeWidth="1.4" />
        <path d="M24 10L64 15.5L107 22.5" stroke={RED} strokeWidth="2.6" /><path d="M106 22.5L123 24M106 22.5L122 27" stroke={RED} strokeWidth="1.6" />
      </g>
      <path d="M60 15a3.4 2.3 8 1 0 6.8 .9a3.4 2.3 8 1 0-6.8-.9Z" fill={RED} />
      <path d="M-108-14C-105-18.5-96-20-90-15C-83-9-68-9-50-11C-32-13-16-20 6-18C28-14 48-4 68 2C62 5 56 7 50 8C38 15 16 18-6 16C-26 15-42 8-54 3C-66-1-78-2-90-3C-98-3.6-105-5-108-8Z" fill={WHITE} />
      <path d="M-50 4C-32 7-10 8 12 6C28 5 42 5 50 8C38 15 16 18-6 16C-25 15-40 9-50 4Z" fill="#d6dbe6" />
      <path d="M-62-4C-54 0-48 3-45 7M-54-6C-46-3-39 2-35 9M-45-8C-37-5-29 2-25 10M44 1L62 2M40 4.5L55 5" fill="none" stroke={LINE} strokeWidth=".9" strokeLinecap="round" />
      {/* Bill, and the bare dark skin around the eye */}
      <path d="M-107-14.4C-119-11-133-6-145-1.6C-132-2-119-3-107-7.2Z" fill={RED} />
      <path d="M-143-2.2C-131-5-119-8-106-10.4" fill="none" stroke="#8e2119" strokeWidth=".9" />
      <path d="M-107.5-12.4C-104-15-100-15.6-97.6-13.2C-100-11-104-10.6-107-10.4Z" fill="#141a26" />
      <circle cx="-100.6" cy="-13.4" r=".8" fill="#f0d99f" />
    </svg>
  );
}

export function StorksScene() {
  return (
    <HolidayStage decoration="storks" motion={motion}>
      <svg className="holiday-shapes">
        {(["glide", "rise"] as const).map(pose => (
          <symbol key={pose} id={`storks-${pose}`} viewBox="-56 -52 112 84">
            <path d="M8 2.5 30 6" stroke={RED} strokeWidth="1.2" strokeLinecap="round" />
            <WingShape wing={small[pose][0]} white="#e8e8e9" line={0.6} />
            <path d="M-30-4C-29-5.6-26-5.6-24.5-4C-20-2-8-5 2-5C9-4 14-1 19 .8C12 4-6 6-15 1C-19-.2-25-.6-30-2Z" fill={WHITE} />
            <path d="M-29.5-4.2-41-.5-29.5-1.8Z" fill={RED} />
            <WingShape wing={small[pose][1]} line={0.6} />
          </symbol>
        ))}
      </svg>
      <div className="holiday-pearl">
        <div className="storks-flock">
          {flock.map(({ pose, x, y, size }) => <i key={x} style={{ left: x, top: y }}><svg width={112 * size} height={84 * size}><use href={`#storks-${pose}`} /></svg></i>)}
        </div>
        <div className="storks-near">
          <i data-wing="far"><svg viewBox="-140 -160 160 170" width="160" height="170"><WingShape wing={farWing} white="#e8e8e9" /></svg></i>
          <i data-wing="body"><Body /></i>
          <i data-wing="near"><svg viewBox="-30 -160 170 170" width="170" height="170"><WingShape wing={nearWing} /></svg></i>
        </div>
      </div>
    </HolidayStage>
  );
}
