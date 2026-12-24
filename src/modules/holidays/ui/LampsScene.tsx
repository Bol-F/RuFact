"use client";

import type { ReactNode } from "react";
import { HolidayStage, vars } from "./HolidayStage.tsx";
import type { Motion } from "./motion.ts";
import "./lamps.css";

const CLAY = "#b9572c", SHADE = "#8c3b1c", RIM = "#dc8450", MARIGOLD = "#f0a63c", MAGENTA = "#d9548c", TEAL = "#48b3a7", BRASS = "#dcc083";

/** The lamps from left to right: place, size and the side of the spout. The middle one looks at the reader. */
const lamps = [[-206, 0.66, -1], [-122, 0.88, -1], [0, 1.12, 0], [122, 0.88, 1], [206, 0.66, 1]];
const motion: Motion[] = [
  { pieces: ".lamps-flame", paces: lamps.map((_, index) => ({ seconds: 2.3 + (index * 7 % 5) * 0.3, ahead: index * 0.9 })), frames: [{ scale: "1.02 .92", rotate: "-2.5deg" }, { scale: ".96 1.03", rotate: ".5deg" }, { scale: "1.03 1.07", rotate: "2.5deg" }], sway: true },
  { pieces: ".lamps-flame > i", paces: lamps.map((_, index) => ({ seconds: 1.7 + (index * 3 % 5) * 0.2, ahead: index * 0.6 })), frames: [{ transform: "scale(1, .86)" }, { transform: "scale(.92, 1.08)" }], sway: true },
];

/** The same mark eight or sixteen times round the middle of the rangoli. The picture ends a little below the middle. */
const Round = ({ times, from = 0, children }: { times: number; from?: number; children: ReactNode }) =>
  Array.from({ length: times }, (_, index) => <g key={index} transform={`rotate(${from + index * 360 / times})`}>{children}</g>);

function Rangoli() {
  return (
    <svg className="lamps-rangoli" viewBox="-190 -190 380 222" width="380" height="222" fill="none" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <Round times={8} from={22.5}>
        <path d="M0-64C-26-82-24-104 0-128C24-104 26-82 0-64Z" fill="#7d2550" stroke={MAGENTA} />
        <path d="M0-80C-11-90-11-100 0-112C11-100 11-90 0-80Z" stroke="#f3a9c6" strokeWidth="1.3" />
      </Round>
      <path d="M-61-61H61V61H-61ZM0-86.3 86.3 0 0 86.3-86.3 0Z" fill="#12223d" stroke="none" />
      <path d="M-61-61H61V61H-61ZM0-86.3 86.3 0 0 86.3-86.3 0ZM-54-54H54V54H-54ZM0-76.4 76.4 0 0 76.4-76.4 0Z" stroke={BRASS} />
      <circle r="47" stroke={TEAL} strokeWidth="1.4" />
      <Round times={16}><path d="M0-24C-5-32-4-37 0-42C4-37 5-32 0-24Z" stroke={MARIGOLD} strokeWidth="1.4" /></Round>
      <Round times={8}>
        <path d="M0-90C-7-98-7-106 0-114C7-106 7-98 0-90Z" fill={TEAL} />
        <circle cy="-121" r="2" fill={BRASS} />
      </Round>
      <circle r="132" stroke={BRASS} />
      <circle r="138" stroke={MARIGOLD} strokeWidth="3.4" strokeDasharray=".1 6.774" />
      <circle r="144" stroke={BRASS} />
      <Round times={16} from={11.25}>
        <path d="M-27-141.5C-22-160-9-166 0-178C9-166 22-160 27-141.5" stroke={MARIGOLD} />
        <path d="M0-148C-9-155-9-161 0-169C9-161 9-155 0-148Z" fill="#1d5c5d" stroke={TEAL} strokeWidth="1.4" />
        <circle cy="-184" r="2.4" fill={MARIGOLD} />
      </Round>
      <Round times={16}><circle cy="-164" r="2" fill={MAGENTA} /></Round>
    </svg>
  );
}

/** A small clay lamp from the side: the bowl, the pinched spout, oil and wick. */
const Side = () => (
  <>
    <path d="M-46-31C-46-14-30-3-16 0H12C28-4 46-18 58-38C40-25 20-19 0-19C-22-19-40-24-46-31Z" fill={CLAY} />
    <path d="M-34-12C-28-6-22-2-16 0H12C20-2 28-7 36-14C18-7-14-6-34-12Z" fill={SHADE} />
    <path d="M-46-31C-41-40-22-44 0-43C24-42 44-41 58-38C42-26 20-19 0-19C-22-19-41-23-46-31Z" fill={RIM} />
    <path d="M-39-31C-34-37-18-40 0-39C20-39 36-38 48-36C36-28 18-23 0-23C-18-23-35-26-39-31Z" fill="#4a1f12" />
    <path d="M-35-30C-28-34-14-36 2-35C16-35 28-34 38-33C28-27 14-24 0-24C-16-24-30-26-35-30Z" fill="#d99a3a" />
    <path d="M4-30C20-30 36-33 53-39" stroke="#fbeccb" strokeWidth="3" strokeLinecap="round" />
    {[-30, -18, -6, 6, 18, 30].map((x, index) => <circle key={x} cx={x} cy={[-17, -13.5, -12, -12, -13.5, -17.5][index]} r="1.9" fill={BRASS} />)}
  </>
);

/** The same lamp from the front, its spout towards the reader. */
const Front = () => (
  <>
    <path d="M-52-34C-50-14-30-3-16 0H16C30-3 50-14 52-34C36-24 20-22 11-22L0-12-11-22C-20-22-36-24-52-34Z" fill={CLAY} />
    <path d="M-37-13C-30-6-22-2-16 0H16C22-2 30-6 37-13C22-6-22-6-37-13Z" fill={SHADE} />
    <path d="M-52-34C-44-44-22-47 0-47S44-44 52-34C38-23 20-23 11-23C7-22 6-12 0-11C-6-12-7-22-11-23C-20-23-38-23-52-34Z" fill={RIM} />
    <path d="M-44-34C-36-41-18-43 0-43S36-41 44-34C34-27 18-27 9-27C4-26 4-18 0-17C-4-18-4-26-9-27C-18-27-34-27-44-34Z" fill="#4a1f12" />
    <path d="M-38-33C-30-38-16-39 0-39S30-38 38-33C28-28 16-28 8-28H-8C-16-28-28-28-38-33Z" fill="#d99a3a" />
    <path d="M0-34V-20" stroke="#fbeccb" strokeWidth="3.4" strokeLinecap="round" />
    {[-36, -25, -13, 13, 25, 36].map((x, index) => <circle key={x} cx={x} cy={[-19, -14.5, -12, -12, -14.5, -19][index]} r="1.9" fill={BRASS} />)}
  </>
);

export function LampsScene() {
  return (
    <HolidayStage decoration="lamps" motion={motion}>
      <div className="lamps">
        <Rangoli />
        {lamps.map(([x, size, side]) => (
          <div key={x} className="lamps-lamp" style={vars({ "--x": `${x}px`, "--size": size, "--spout": `${side ? side * 54 : 0}px`, "--lip": side ? "-38px" : "-20px" })}>
            <svg viewBox="-60 -50 120 50" width="120" height="50" fill="none">{side ? <g transform={`scale(${side} 1)`}><Side /></g> : <Front />}</svg>
            <span className="lamps-flame">
              <svg viewBox="-14 -46 28 48" width="28" height="48"><path d="M2-46C3-34 12-24 12-12A12 13 0 0 1-12-12C-12-25-1-30 2-46Z" fill={MARIGOLD} /></svg>
              <i><svg viewBox="-14 -46 28 48" width="28" height="48"><path d="M1-31C2-23 7-17 7-9A7 8 0 0 1-7-9C-7-17-1-21 1-31Z" fill="#fff0c0" /></svg></i>
            </span>
          </div>
        ))}
      </div>
    </HolidayStage>
  );
}
