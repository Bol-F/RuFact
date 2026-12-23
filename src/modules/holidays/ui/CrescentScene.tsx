"use client";

import { GirihStar } from "#src/shared/ui/GirihStar.tsx";
import { HolidayStage, scatter, vars } from "./HolidayStage.tsx";
import { SWING, type Motion } from "./motion.ts";

/** Small stars on threads: distance from the crescent, length of the thread, size. */
const hanging = [[-330, 46, 26], [-262, 104, 34], [-196, 58, 22], [-140, 138, 28], [116, 74, 30], [178, 128, 24], [236, 52, 28]];
const sparks = Array.from({ length: 26 }, (_, index) => ({
  seconds: 7, ahead: scatter(index, 0.618) * 7,
  style: vars({
    // Beside the title and its text, never behind them.
    "--x": `${(index % 6 === 0 ? scatter(index, 0.7549) * 11 : 50 + scatter(index, 0.7549) * 50).toFixed(1)}%`, "--y": `${(scatter(index, 0.5698) * 96).toFixed(1)}%`,
    "--size": `${(2 + scatter(index, 0.618) * 2.4).toFixed(1)}px`,
  }),
}));
const motion: Motion[] = [
  { pieces: ".holiday-sky > i", paces: sparks, frames: [{ opacity: 0.12 }, { opacity: 0.85 }], sway: true },
  { pieces: ".holiday-hanging > span", paces: hanging.map((_, index) => ({ seconds: 7, ahead: index * 1.3 })), frames: SWING, sway: true },
  { pieces: ".holiday-crescent", paces: [{ seconds: 9, ahead: 4 }], frames: SWING, sway: true },
];

export function CrescentScene() {
  return (
    <HolidayStage decoration="crescent" motion={motion}>
      <div className="holiday-sky">{sparks.map(({ style }, index) => <i key={index} style={style} />)}</div>
      <div className="holiday-hanging">
        {hanging.map(([x, length, size]) => (
          <span key={x} style={vars({ "--x": `${x}px`, "--length": `${length}px`, "--size": `${size}px` })}><GirihStar /></span>
        ))}
        <div className="holiday-crescent">
          <svg viewBox="0 0 200 260" width="200" height="260">
            <path d="M92 0V46" stroke="#c6a867" strokeWidth="1.4" />
            {/* The crescent opens to the right and holds the site's star. */}
            <path d="M92 46A84 84 0 1 0 168 166A66 66 0 1 1 92 46Z" fill="#dcc083" />
            <path d="M80 60A72 72 0 0 0 36 150A72 72 0 0 0 140 188" fill="none" stroke="#12223d" strokeWidth="1.6" strokeLinecap="round" strokeDasharray="1 7" />
            <path d="M124 0V89" stroke="#8d7a50" strokeWidth="1" />
            <g transform="translate(124 116)" fill="none" stroke="#f0d99f" strokeWidth="2.2"><path d="M-19-19h38v38h-38zM0-27 27 0 0 27-27 0z" /><circle r="8" /></g>
          </svg>
        </div>
      </div>
    </HolidayStage>
  );
}
