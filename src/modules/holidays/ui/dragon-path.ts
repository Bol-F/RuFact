/** One step of the dragon's way: a place and the direction it is heading. */
export interface Step { x: number; y: number; turn: number }

const STEPS = 72;

/**
 * A closed way around a centre, clockwise, with gentle waves in and out: two half circles of radius `ry`, drawn apart to the
 * width `rx`, so that the bends stay wide. Steps lie equally far apart, so the pace is even.
 */
export function dragonPath(rx: number, ry: number, wave: number): { steps: Step[]; length: number } {
  const point = (part: number) => {
    const angle = part * 2 * Math.PI, swing = wave * Math.sin(angle * 4);
    return { x: (ry + swing) * Math.cos(angle) + (rx - ry) * Math.tanh(3 * Math.cos(angle)), y: (ry + swing) * Math.sin(angle) };
  };
  const fine = Array.from({ length: STEPS * 12 + 1 }, (_, index) => point(index / (STEPS * 12)));
  const far = [0];
  for (let index = 1; index < fine.length; index += 1) far.push(far[index - 1] + Math.hypot(fine[index].x - fine[index - 1].x, fine[index].y - fine[index - 1].y));
  const length = far[far.length - 1];

  const steps: Step[] = [];
  let at = 0, turn = 0;
  for (let index = 0; index <= STEPS; index += 1) {
    while (at < fine.length - 2 && far[at + 1] < length * index / STEPS) at += 1;
    const next = Math.atan2(fine[at + 1].y - fine[at].y, fine[at + 1].x - fine[at].x) * 180 / Math.PI;
    // Keep turning the same way across ±180°, or the plate would spin backwards there.
    turn = index === 0 ? next : turn + ((next - turn + 540) % 360) - 180;
    steps.push({ x: fine[at].x, y: fine[at].y, turn });
  }
  return { steps, length };
}

export const place = ({ x, y, turn }: Step) => `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) rotate(${turn.toFixed(1)}deg)`;

/** Where something is that follows the head at this distance. */
export function behind(steps: Step[], length: number, start: number, distance: number): Step {
  const part = (((start * length - distance) / length) % 1 + 1) % 1;
  return steps[Math.round(part * STEPS)];
}
