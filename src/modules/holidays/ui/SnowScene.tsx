"use client";

import { HolidayStage, scatter, vars } from "./HolidayStage.tsx";
import { falling, type Motion } from "./motion.ts";

const FLAKES = 69;
const ARMS = [0, 60, 120, 180, 240, 300];

/** Dots and, for every third flake, a crystal. Crystals fall beside the title and its text, dots fall everywhere. */
const flakes = Array.from({ length: FLAKES }, (_, index) => {
  const crystal = index % 3 === 0;
  const depth = scatter(index, 0.618), across = scatter(index, 0.7549), fallen = scatter(index, 0.5698);
  const seconds = crystal ? 23 - depth * 8 : 28 - depth * 9;
  return {
    seconds, ahead: fallen * seconds,
    shape: crystal ? `#flake-${index % 2}` : null,
    style: vars({
      "--x": `${(crystal ? (across < 0.2 ? across * 50 : 45 + (across - 0.2) * 67) : across * 100).toFixed(1)}%`,
      "--size": `${(crystal ? 14 + depth * 14 : 3 + depth * 4.5).toFixed(1)}px`, "--rest": fallen.toFixed(3),
      "--drift": `${((depth - 0.35) * 80).toFixed(0)}px`, "--turn": `${index % 4 < 2 ? 200 : -200}deg`, "--strength": (0.55 + depth * 0.4).toFixed(2),
    }),
  };
});

const motion: Motion[] = [
  ...falling(flakes, flakes.filter(({ shape }) => shape)),
  // Neighbouring bulbs take turns.
  { pieces: "[data-lit]", paces: [{ seconds: 3.6, ahead: 0 }, { seconds: 3.6, ahead: 3.6 }], frames: [{ opacity: 0.25 }, { opacity: 1 }], sway: true },
];

const COLOURS = ["#ffdf9b", "#f08d76", "#a9caff", "#ffdf9b", "#9fdcb8"];
/** One swag of the string: five bulbs on a hanging cable, 260 wide. */
const bulbs = COLOURS.map((colour, index) => {
  const x = 26 + index * 52;
  const at = x / 260;
  return { colour, x, y: 4 + 4 * 22 * at * (1 - at) };
});

function Lights({ lit }: { lit: 0 | 1 | null }) {
  const id = `lights-${lit ?? "string"}`;
  return (
    <svg className="holiday-lights" data-lit={lit ?? undefined}>
      <defs>
        <pattern id={id} width="260" height="64" patternUnits="userSpaceOnUse">
          {lit === null ? <path d="M0 4Q130 48 260 4" fill="none" stroke="#5f7397" strokeWidth="1.5" /> : null}
          {bulbs.map(({ colour, x, y }, index) => lit === null ? (
            <g key={x} transform={`translate(${x} ${y}) rotate(${(2 - index) * 5})`}>
              <path d="M-2.5 -1h5v5h-5z" fill="#8fa0bd" />
              <path d="M0 18C-5.5 13-5 4 0 4S5.5 13 0 18Z" fill={colour} />
            </g>
          ) : index % 2 === lit ? <circle key={x} cx={x} cy={y + 11} r="17" fill={`url(#glow-${index})`} /> : null)}
        </pattern>
        {lit === null ? null : bulbs.map(({ colour }, index) => (
          <radialGradient key={index} id={`glow-${index}`}>
            <stop offset="0" stopColor={colour} stopOpacity=".62" />
            <stop offset="1" stopColor={colour} stopOpacity="0" />
          </radialGradient>
        ))}
      </defs>
      <rect width="100%" height="64" fill={`url(#${id})`} />
    </svg>
  );
}

export function SnowScene() {
  return (
    <HolidayStage decoration="snow" motion={motion}>
      <svg className="holiday-shapes">
        <symbol id="flake-0" viewBox="-50 -50 100 100">
          {ARMS.map(turn => <path key={turn} transform={`rotate(${turn})`} d="M0 0V-46M0-17 12-28M0-17-12-28M0-31 9-39M0-31-9-39" />)}
        </symbol>
        <symbol id="flake-1" viewBox="-50 -50 100 100">
          {ARMS.map(turn => <path key={turn} transform={`rotate(${turn})`} d="M0-14V-46M0-32 10-42M0-32-10-42M0-14 12.1-7" />)}
        </symbol>
      </svg>
      <div className="holiday-fall">
        {flakes.map(({ shape, style }, index) => (
          <i key={index} style={style}>{shape ? <svg><use href={shape} /></svg> : null}</i>
        ))}
      </div>
      <Lights lit={0} />
      <Lights lit={1} />
      <Lights lit={null} />
    </HolidayStage>
  );
}
