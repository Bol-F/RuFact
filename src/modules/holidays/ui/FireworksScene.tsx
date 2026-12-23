"use client";

import { HolidayStage, vars } from "./HolidayStage.tsx";

const RAYS = Array.from({ length: 16 }, (_, index) => index * 22.5);

/** The colours of the flag, and the site's brass. Each burst blooms once in eight seconds; about three are open at a time. */
const bursts = [
  { place: "main", colour: "#f0cf85", tip: "#fff3d6", late: -1.6 },
  { place: "left", colour: "#63c7ea", tip: "#e3f7ff", late: -5.6 },
  { place: "right", colour: "#7bdc9f", tip: "#eafff1", late: -3.6 },
  { place: "far", colour: "#ffffff", tip: "#bfe6f7", late: -0.2 },
  { place: "low", colour: "#f39a8c", tip: "#ffe9e4", late: -6.8 },
];

export function FireworksScene() {
  return (
    <HolidayStage decoration="fireworks">
      {bursts.map(({ place, colour, tip, late }) => (
        <div key={place} className="holiday-burst" data-place={place} style={vars({ "--late": `${late}s` })}>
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
