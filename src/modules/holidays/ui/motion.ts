/** Seconds for one round, and how far into it a piece already is when the decoration appears. */
export interface Pace { seconds: number; ahead: number }

/** One kind of endless movement. */
export interface Motion {
  /** Selector of the pieces that move this way, and the pace of each, in the order of the drawing. */
  pieces: string;
  paces: readonly Pace[];
  frames: Keyframe[];
  /** Back and forth, gently, instead of round after round. */
  sway?: true;
}

const FALL: Keyframe[] = [
  { translate: "0 -40px", opacity: 0 },
  { opacity: "var(--strength)", offset: 0.08 },
  { opacity: "var(--strength)", offset: 0.72 },
  { translate: "var(--drift) var(--deep)", opacity: 0 },
];
const TURN: Keyframe[] = [{ transform: "translateX(-9px) rotate(0)" }, { transform: "translateX(9px) rotate(var(--turn))" }];
export const SWING: Keyframe[] = [{ rotate: "-2.5deg" }, { rotate: "2.5deg" }];

/** Snowflakes and petals fall at their own pace; those that have a shape turn on the way. */
export const falling = (pieces: readonly Pace[], shaped = pieces): Motion[] => [
  { pieces: ".holiday-fall > i", paces: pieces, frames: FALL },
  { pieces: ".holiday-fall svg", paces: shaped.map(({ seconds, ahead }) => ({ seconds: seconds * 0.8, ahead })), frames: TURN, sway: true },
];

/**
 * Movement is started by script and not in the stylesheet, because React listens for the events of CSS animations: every
 * new round of every snowflake would wake the page. Started like this, it runs on the graphics side alone, as long as
 * nothing hidden is started and every drawing that turns as a whole has an HTML element around it.
 */
export const movingPieces = (layer: HTMLElement, motions: readonly Motion[]) => motions.flatMap(({ pieces, paces, frames, sway }) =>
  [...layer.querySelectorAll(pieces)].flatMap((piece, index) => {
    if (!piece.getClientRects().length) return [];
    const { seconds, ahead } = paces[index];
    const timing: KeyframeAnimationOptions = { duration: seconds * 1000, delay: -ahead * 1000, iterations: Infinity };
    return [{ piece, frames, timing: sway ? { ...timing, direction: "alternate" as const, easing: "ease-in-out" } : timing }];
  }));
