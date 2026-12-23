"use client";

import { HolidayStage } from "./HolidayStage.tsx";
import type { Motion } from "./motion.ts";

const RAYS = Array.from({ length: 16 }, (_, index) => index * 22.5);

/** The colours of the flag, and the site's brass. Each burst blooms once in eight seconds; about three are open at a time. */
const bursts = [
  { place: "main", colour: "#f0cf85", tip: "#fff3d6", ahead: 1.6 },
  { place: "left", colour: "#63c7ea", tip: "#e3f7ff", ahead: 5.6 },
  { place: "right", colour: "#7bdc9f", tip: "#eafff1", ahead: 3.6 },
  { place: "far", colour: "#ffffff", tip: "#bfe6f7", ahead: 0.2 },
  { place: "low", colour: "#f39a8c", tip: "#ffe9e4", ahead: 6.8 },
];

const paces = bursts.map(({ ahead }) => ({ seconds: 8, ahead }));
const motion: Motion[] = [
  // One slow bloom, then rest. Brightness never jumps: it rises for more than half a second and fades for two.
  { pieces: ".holiday-burst", paces, frames: [
    { scale: 0.1, opacity: 0, easing: "cubic-bezier(.16, .8, .3, 1)" },
    { opacity: 1, offset: 0.08 },
    { scale: 1, opacity: 1, easing: "ease-in-out", offset: 0.45 },
    { scale: 1.06, opacity: 0, offset: 0.72 },
    { scale: 1.06, opacity: 0 },
  ] },
  // The embers sink a little while the burst fades.
  { pieces: ".holiday-burst svg + svg", paces, frames: [
    { transform: "translateY(0) scale(1)" },
    { transform: "translateY(0) scale(1)", easing: "ease-in", offset: 0.38 },
    { transform: "translateY(6%) scale(1.04)", offset: 0.72 },
    { transform: "translateY(6%) scale(1.04)" },
  ] },
];

export function FireworksScene() {
  return (
    <HolidayStage decoration="fireworks" motion={motion}>
      {bursts.map(({ place, colour, tip }) => (
        <div key={place} className="holiday-burst" data-place={place}>
          <svg viewBox="-100 -100 200 200" stroke={colour} strokeLinecap="round" fill="none">
            {/* The star the burst opens from: the site's own, two squares turned by 45 degrees. */}
            <path d="M-13-13h26v26h-26zM0-18.4 18.4 0 0 18.4-18.4 0z" strokeWidth="1.6" opacity=".9" />
            {RAYS.map((turn, index) => (
              <path key={turn} transform={`rotate(${turn})`} d={index % 2 ? "M0-30V-58" : "M0-34V-78"} strokeWidth={index % 2 ? 2.2 : 3.2} />
            ))}
          </svg>
          <svg viewBox="-100 -100 200 200" fill={tip}>
            {RAYS.map((turn, index) => <circle key={turn} transform={`rotate(${turn})`} cy={index % 2 ? -66 : -90} r={index % 2 ? 2.6 : 3.8} />)}
            {RAYS.map((turn, index) => index % 2 ? null : <circle key={turn} transform={`rotate(${turn + 8})`} cy="-78" r="1.9" opacity=".8" />)}
          </svg>
        </div>
      ))}
    </HolidayStage>
  );
}
