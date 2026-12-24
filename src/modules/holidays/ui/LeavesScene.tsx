"use client";

import { HolidayStage, scatter, vars } from "./HolidayStage.tsx";
import { falling, type Motion } from "./motion.ts";
import "./leaves.css";

const OCHRE = "#dba042", RUST = "#b9562c", OLIVE = "#98904a", PAPER = "#f6ecd3", RULE = "#c9b78e", BRASS = "#c6a867";
const LEAVES = 13;

/** Leaves fall slowly in the free part of the band only, and turn less than halfway round. */
const leaves = Array.from({ length: LEAVES }, (_, index) => {
  const depth = scatter(index, 0.618), across = scatter(index, 0.7549), fallen = scatter(index, 0.5698);
  const seconds = 30 - depth * 8;
  return {
    seconds, ahead: fallen * seconds, shape: `#leaves-chinor-${index % 2}`, colour: [OCHRE, RUST, OLIVE][index % 3],
    style: vars({
      "--x": `calc(50% + min(700px, 50%) * ${(0.45 + across * 0.49).toFixed(3)})`, "--wide": (26 + depth * 26).toFixed(1), "--rest": fallen.toFixed(3), "--lean": `${(scatter(index, 0.381) * 280 - 140).toFixed(0)}deg`,
      "--drift": `calc(var(--wind, 1) * ${(-10 - depth * 50).toFixed(0)}px)`, "--turn": `${index % 2 ? 120 : -140}deg`, "--strength": (0.75 + depth * 0.25).toFixed(2),
    }),
  };
});
const motion: Motion[] = falling(leaves);

/** The five lobes of a chinor leaf, each with its turn round the end of the stalk and its length. */
const LOBES = [
  [[3, 1], [-48, 0.96], [53, 0.9], [-98, 0.7], [105, 0.62]],
  [[-2, 1], [-54, 0.88], [47, 0.96], [-104, 0.62], [97, 0.68]],
];
const Chinor = ({ kind, plain }: { kind: 0 | 1; plain?: true }) => (
  <>
    <path d="M0 0C1 14-1 26-6 38" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" />
    {LOBES[kind].map(([turn, size]) => <path key={turn} transform={`rotate(${turn}) scale(${size})`} d="M-6 9C-14 2-13-14-12-24C-11.5-31-13-35-16-39Q-13-43-12.5-48Q-12-53-13-58C-7-62-3-69 0-80C3-69 7-62 13-58Q12-53 12.5-48Q13-43 16-39C13-35 11.5-31 12-24C13-14 14 2 6 9Z" fill="currentColor" />)}
    {plain ? null : LOBES[kind].map(([turn, size]) => <path key={turn} transform={`rotate(${turn}) scale(${size})`} d="M0 0V-70M0-22C-3-28-7-32-12-36M0-22C3-28 7-32 12-36M0-41C-2-47-5-51-9-54M0-41C2-47 5-51 9-54" fill="none" stroke="#fbe9bf" strokeWidth="1.4" strokeLinecap="round" opacity=".7" />)}
  </>
);

/** Far and near edge of the right page, from the fold outwards, and the line where its paper lies on the cover. */
const FAR = [[0, -126], [34, -147], [84, -145], [138, -130]], NEAR = [[0, -31], [40, -60], [100, -55], [170, -32]], UNDER = [[0, -17], [40, -18], [100, -18], [171, -17]];
const between = (from: number[][], to: number[][], share: number) => from.map((place, index) => place.map((value, axis) => value + (to[index][axis] - value) * share));
const curve = (places: number[][], way: number, start = "M") => { const [first, ...rest] = places.map(([x, y]) => `${(x * way).toFixed(1)} ${y.toFixed(1)}`); return `${start}${first}C${rest.join(" ")}`; };
/** A point of a page: 0 to 1 from the fold outwards, and 0 to 1 from the far edge to the near one. */
const point = (out: number, near: number, way: number) => {
  const share = [(1 - out) ** 3, 3 * out * (1 - out) ** 2, 3 * out ** 2 * (1 - out), out ** 3];
  const [x, y] = between(FAR, NEAR, near).reduce((sum, place, index) => sum.map((value, axis) => value + place[axis] * share[index]), [0, 0]);
  return `${(x * way).toFixed(1)} ${y.toFixed(1)}`;
};
const row = (near: number, way: number, from: number, to: number) => Array.from({ length: 9 }, (_, index) => point(from + (to - from) * index / 8, near, way)).join("L");
/** The site's star, lying on the left page. */
const emblem = [0, 45].map(lean => `M${[0, 90, 180, 270].map(turn => { const at = (turn + lean) * Math.PI / 180; return point(0.52 + 0.105 * Math.sin(at), 0.26 - 0.155 * Math.cos(at), -1); }).join("L")}Z`).join("");

function Book() {
  return (
    <svg viewBox="-190 -170 380 170" width="380" height="170" strokeLinecap="round" strokeLinejoin="round">
      <path d="M-184-10-149-135H149L184-10V-4Q184 0 180 0H-180Q-184 0-184-4Z" fill="#8a4225" />
      <path d="M-184-10H184" stroke="#5e2a17" strokeWidth="1.5" />
      <path d="M-175-14-143-131M175-14 143-131" stroke={BRASS} strokeWidth="1.2" />
      {[-1, 1].map(way => (
        <g key={way} fill="none">
          <path d={`${curve(NEAR, way)}${curve([...UNDER].reverse(), way, "L")}Z`} fill="#dccb9e" />
          <path d={[0.2, 0.4, 0.6, 0.8].map(share => curve(between(NEAR, UNDER, share), way)).join("")} stroke="#a8935f" strokeWidth=".9" />
          <path d={`${curve(NEAR, way)}${curve([...FAR].reverse(), way, "L")}Z`} fill={PAPER} />
          <path d={`M${row(0, way, 0, 0.05)}L${row(1, way, 0.07, 0)}Z`} fill="#e8d9b4" />
          <path d={[0.14, 0.25, 0.37, 0.5, 0.64, 0.79, 0.93].slice(way < 0 ? 3 : 0).map(near => `M${row(near, way, 0.18, 0.9)}`).join("")} stroke={RULE} strokeWidth="1.2" />
        </g>
      ))}
      <path d={emblem} fill="none" stroke="#a88a48" strokeWidth="1.5" />
      <g transform="translate(92 -80) scale(1 .7) rotate(24) scale(.86)">
        <g transform="translate(-1 5)" color="#dccaa0"><Chinor kind={0} plain /></g>
        <g color={RUST}><Chinor kind={0} /></g>
      </g>
      <path d="M2-125C8-120 11-108 11-92C11-74 14-62 17-46L14-6 20.5-11 28-6 29-51C24-66 22-78 21-92C20-110 14-122 2-125Z" fill={BRASS} />
      <path d="M17-46C21-49 25-51 29-51" fill="none" stroke="#8d7440" strokeWidth="1.2" />
    </svg>
  );
}

export function LeavesScene() {
  return (
    <HolidayStage decoration="leaves" motion={motion}>
      <svg className="holiday-shapes">
        {([0, 1] as const).map(kind => <symbol key={kind} id={`leaves-chinor-${kind}`} viewBox="-80 -80 160 122"><Chinor kind={kind} /></symbol>)}
      </svg>
      <div className="holiday-fall leaves-fall">
        {leaves.map(({ shape, colour, style }, index) => <i key={index} style={{ ...style, color: colour }}><svg><use href={shape} /></svg></i>)}
      </div>
      <div className="leaves-book"><Book /></div>
    </HolidayStage>
  );
}
