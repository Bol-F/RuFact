"use client";

import { HolidayStage, scatter, vars } from "./HolidayStage.tsx";
import { falling, type Motion } from "./motion.ts";

const PETALS = 22;
const TURNS = [0, 72, 144, 216, 288];
const petals = Array.from({ length: PETALS }, (_, index) => {
  const depth = scatter(index, 0.618), across = scatter(index, 0.7549), fallen = scatter(index, 0.5698);
  const seconds = 21 - depth * 7;
  return {
    seconds, ahead: fallen * seconds,
    style: vars({
      // The branch is on the right, so most petals start there and the wind carries them left.
      "--x": `${(38 + across * 64).toFixed(1)}%`, "--size": `${(9 + depth * 7).toFixed(1)}px`, "--rest": fallen.toFixed(3),
      "--drift": `${(-160 - depth * 170).toFixed(0)}px`, "--turn": `${index % 2 ? 340 : -300}deg`, "--strength": (0.65 + depth * 0.35).toFixed(2),
    }),
  };
});
const motion: Motion[] = [
  ...falling(petals),
  { pieces: ".holiday-branch", paces: [{ seconds: 9, ahead: 0 }], frames: [{ rotate: "-1deg" }, { rotate: "1.2deg" }], sway: true },
];

/** Open flowers on the branch: place, size and turn. */
const flowers = [
  [506, 52, 1.05, 10], [462, 92, 0.86, 48], [434, 44, 0.8, 20], [396, 88, 1.12, 64], [350, 60, 0.9, 5], [322, 112, 1, 30],
  [282, 76, 0.82, 52], [240, 120, 1.08, 12], [198, 96, 0.78, 40], [150, 136, 0.92, 25], [372, 148, 0.8, 15], [262, 168, 0.86, 58],
];
/** Closed buds towards the tips: place and turn. */
const buds = [[108, 148, -100], [126, 118, -60], [216, 186, 170], [176, 168, -160], [338, 182, 175], [414, 128, 160], [302, 44, -20], [478, 26, 10]];

export function BlossomScene() {
  return (
    <HolidayStage decoration="blossom" motion={motion}>
      <svg className="holiday-shapes">
        <symbol id="petal" viewBox="0 0 20 24"><path d="M10 23C2 18-1 10 3 4C6 0 14 0 17 4C21 10 18 18 10 23Z" /></symbol>
        <symbol id="flower" viewBox="-30 -30 60 60">
          {TURNS.map(turn => <path key={turn} transform={`rotate(${turn})`} d="M0-2C-12-6-15-16-10-23C-6-29 6-29 10-23C15-16 12-6 0-2Z" fill="#fff1f0" stroke="#f3a9b4" strokeWidth=".9" />)}
          {TURNS.map(turn => <path key={turn} transform={`rotate(${turn})`} d="M0-3C-4-6-4-11 0-15C4-11 4-6 0-3Z" fill="#f08a9c" opacity=".75" />)}
          {TURNS.map(turn => <path key={turn} transform={`rotate(${turn + 36})`} d="M0 0V-12" stroke="#c6a867" strokeWidth="1.1" />)}
          {TURNS.map(turn => <circle key={turn} transform={`rotate(${turn + 36})`} cx="0" cy="-12.5" r="1.7" fill="#e7b84f" />)}
          <circle r="3.4" fill="#a63a4e" />
        </symbol>
        <symbol id="bud" viewBox="-10 -20 20 26">
          <path d="M0-19C7-15 8-6 0 0C-8-6-7-15 0-19Z" fill="#f3a3b1" />
          <path d="M0-4C3-6 6-6 6-9C7-4 4 1 0 3C-4 1-7-4-6-9C-6-6-3-6 0-4Z" fill="#a2414e" />
        </symbol>
      </svg>
      <div className="holiday-fall">
        {petals.map(({ style }, index) => <i key={index} style={style}><svg><use href="#petal" /></svg></i>)}
      </div>
      <div className="holiday-branch">
        <svg viewBox="0 0 560 220" width="560" height="220">
          <g fill="none" stroke="#a98467" strokeLinecap="round">
            <path d="M566 34C520 46 498 72 452 70C404 68 380 72 344 84C300 98 276 88 236 104C200 118 168 122 118 146" strokeWidth="7" />
            <path d="M452 70C440 60 436 52 434 44M486 66C484 48 480 38 478 28M404 70C412 92 416 108 414 126M344 84C356 104 368 120 372 146M364 119C358 146 348 160 340 180M300 92C300 76 302 62 302 48M276 95C284 118 272 140 262 166M276 129C258 146 236 160 218 184M208 113C196 130 188 146 178 166M168 124C156 122 142 122 128 119" strokeWidth="3.4" />
          </g>
          <path d="M560 33C516 44 496 69 452 67C406 65 380 69 344 81C300 95 276 85 236 101" fill="none" stroke="#d2b08c" strokeWidth="1.6" strokeLinecap="round" />
          {buds.map(([x, y, turn]) => <use key={`${x}-${y}`} href="#bud" x="-10" y="-20" width="20" height="26" transform={`translate(${x} ${y}) rotate(${turn})`} />)}
          {flowers.map(([x, y, size, turn]) => <use key={`${x}-${y}`} href="#flower" x="-30" y="-30" width="60" height="60" transform={`translate(${x} ${y}) rotate(${turn}) scale(${size * 0.82})`} />)}
        </svg>
      </div>
    </HolidayStage>
  );
}
