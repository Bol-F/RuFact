"use client";

import { HolidayStage } from "./HolidayStage.tsx";
import type { Motion } from "./motion.ts";
import "./ribbons.css";

/** From one edge of a ribbon to the other. Where the ribbon runs along this line it turns over and shows its back. */
const ACROSS = [21, 16];

/** A stretch between two turns: its upper edge as a curve (a start, then two handles and an end each time), and the cut in the last one. */
interface Stretch { turned?: true; edge: readonly number[]; notch?: string }
interface Ribbon { name: "green" | "white" | "blue"; face: string; back: string; seconds: number; stretches: readonly Stretch[] }

/** From the lowest to the highest. They start far to the right, past the edge of the page, so that a wide window finds more of them. */
const ribbons: readonly Ribbon[] = [
  { name: "green", face: "#1eb53a", back: "#127a2b", seconds: 11, stretches: [
    { edge: [1000, 156, 900, 170, 764, 86, 664, 100, 564, 114, 500, 222, 408, 222, 395.6, 222, 385.2, 217.7, 376, 210.7] },
    { turned: true, edge: [376, 210.7, 343.7, 186.1, 326.3, 127.9, 294, 103.3] },
    { edge: [294, 103.3, 284.8, 96.3, 274.4, 92, 262, 92, 200, 92, 180, 160, 152, 194, 136, 214, 116, 226, 86, 226], notch: "109.5 234" },
  ] },
  { name: "white", face: "#fbf8f1", back: "#bcc4d4", seconds: 9.5, stretches: [
    { edge: [1000, 128, 900, 142, 764, 54, 664, 68, 562, 82, 506, 192, 416, 192, 403.6, 192, 393.2, 187.8, 384, 180.8] },
    { turned: true, edge: [384, 180.8, 350.3, 155, 333.6, 92, 300.4, 66.7] },
    { edge: [300.4, 66.7, 291.7, 60, 281.7, 56, 270, 56, 198, 56, 178, 178, 104, 178, 76, 178, 56, 184, 32, 200], notch: "53.3 200.8" },
  ] },
  { name: "blue", face: "#0099b5", back: "#066a80", seconds: 8, stretches: [
    { edge: [1000, 100, 900, 114, 760, 23, 664, 36, 560, 50, 512, 160, 424, 160, 411.5, 160, 400.9, 155.7, 391.7, 148.7] },
    { turned: true, edge: [391.7, 148.7, 356.8, 122.2, 340.9, 55.9, 307.4, 30.3] },
    { edge: [307.4, 30.3, 298.9, 23.9, 289.3, 20, 278, 20, 206, 20, 186, 138, 108, 138, 93.5, 138, 82.2, 134.3, 73.8, 127.9] },
    { turned: true, edge: [73.8, 127.9, 56.7, 114.9, 51.3, 90.8, 54, 64], notch: "63.2 84.9" },
  ] },
];

/** Stars beside the crescent: distance from its middle, and size. */
const stars = [[36, -33, 16], [69, -9, 21], [41, 21, 14], [25, -5, 11]];

const motion: Motion[] = [
  // Each ribbon turns around a point past the right edge at its own pace, so the loose ends move apart and together again.
  { pieces: ".ribbons-cloth", paces: ribbons.map(({ seconds }, index) => ({ seconds, ahead: seconds * (0.5 + index * 0.35) })), frames: [{ rotate: "-1.1deg" }, { rotate: "1.1deg" }], sway: true },
  { pieces: ".ribbons-sky > i", paces: stars.map((_, index) => ({ seconds: 5.5, ahead: index * 2.3 })), frames: [{ opacity: 0.5 }, { opacity: 1 }], sway: true },
];

/** The points of an edge, moved part of the way (0 to 1) to the other edge. */
const moved = (edge: readonly number[], part: number) => Array.from({ length: edge.length / 2 }, (_, index) =>
  `${(edge[index * 2] + ACROSS[0] * part).toFixed(1)} ${(edge[index * 2 + 1] + ACROSS[1] * part).toFixed(1)}`);
const line = (points: readonly string[]) => `${points[0]}C${points.slice(1).join(" ")}`;
/** A strip along the ribbon, as wide as the part of it between `from` and `to`. */
const strip = ({ edge, notch }: Stretch, from: number, to: number) =>
  `M${line(moved(edge, from))}L${notch && to - from === 1 ? `${notch}L` : ""}${line(moved(edge, to).reverse())}Z`;

function Cloth({ name, face, back, stretches }: Ribbon) {
  return (
    <div className="ribbons-cloth">
      <svg viewBox="0 0 1000 268" width="1000" height="268">
        {[...stretches].sort((one, other) => Number(other.turned ?? false) - Number(one.turned ?? false)).map(stretch => {
          const whole = strip(stretch, 0, 1), end = stretch.notch ? `ribbons-end-${name}` : undefined;
          return (
            <g key={stretch.edge[0]}>
              {end ? <clipPath id={end}><path d={whole} /></clipPath> : null}
              <path d={whole} fill={stretch.turned ? back : face} />
              <g clipPath={end && `url(#${end})`} fill={stretch.turned ? "#8f1220" : "#ce1126"} stroke="#dcc083" strokeWidth=".9">
                {/* The white one carries the thin red lines that part the colours on the flag, the others a brass thread. */}
                {name === "white"
                  ? <path d={strip(stretch, 0, 0.1) + strip(stretch, 0.9, 1)} stroke="none" />
                  : <path d={`M${line(moved(stretch.edge, 0.14))}M${line(moved(stretch.edge, 0.86))}`} fill="none" opacity={stretch.turned ? 0.55 : 0.85} />}
              </g>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

export function RibbonsScene() {
  return (
    <HolidayStage decoration="ribbons" motion={motion}>
      <svg className="holiday-shapes">
        <symbol id="ribbons-star" viewBox="-10 -10 20 20">
          <path d="M0-10 2.1-5.2 7.1-7.1 5.2-2.1 10 0 5.2 2.1 7.1 7.1 2.1 5.2 0 10-2.1 5.2-7.1 7.1-5.2 2.1-10 0-5.2-2.1-7.1-7.1-2.1-5.2Z" fill="#fff" />
        </symbol>
      </svg>
      <div className="ribbons">
        {ribbons.map(ribbon => <Cloth key={ribbon.name} {...ribbon} />)}
        <div className="ribbons-sky">
          <svg viewBox="-32 -32 64 64" width="64" height="64"><path d="M9-30A31 31 0 1 0 9 30A26.5 26.5 0 1 1 9-30Z" fill="#fff" /></svg>
          {stars.map(([x, y, size]) => <i key={x} style={{ left: x - size / 2, top: y - size / 2, width: size, height: size }}><svg width={size} height={size}><use href="#ribbons-star" /></svg></i>)}
        </div>
      </div>
    </HolidayStage>
  );
}
