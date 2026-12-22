import type { Avatar } from "../domain/avatar.ts";

const backgrounds: Record<Avatar["color"], string> = {
  navy: "#14294d", blue: "#1b4d8f", graphite: "#2f3a4a", teal: "#0f4c4a", burgundy: "#5b1f2e", forest: "#24432c", plum: "#3d2a52", umber: "#4d3422",
};
const IVORY = "#f4f1ea";
const GOLD = "#b08d4a";
const metals: Record<Avatar["metal"], [outer: string, inner: string]> = {
  "gold-ivory": [GOLD, IVORY], "ivory-gold": [IVORY, GOLD], ivory: [IVORY, IVORY], gold: [GOLD, GOLD],
};

/** Corners of a star with `count` points, alternating between the two radii. */
function star(count: number, outer: number, inner: number, turn = 0) {
  return Array.from({ length: count * 2 }, (_, index) => {
    const angle = Math.PI * (index / count) - Math.PI / 2 + turn;
    const radius = index % 2 ? inner : outer;
    // Rounded, so the server and the browser draw identical markup.
    return `${(50 + radius * Math.cos(angle)).toFixed(1)},${(50 + radius * Math.sin(angle)).toFixed(1)}`;
  }).join(" ");
}

/** Decorative: whatever wraps it names the control. */
export function AvatarPicture({ avatar, size }: { avatar: Avatar; size: number }) {
  const count = Number(avatar.points);
  const [outer, inner] = metals[avatar.metal];
  const broad = avatar.star === "broad";
  return (
    <svg className="avatar-picture" width={size} height={size} viewBox="0 0 100 100" aria-hidden="true" focusable="false">
      <circle cx="50" cy="50" r="50" fill={backgrounds[avatar.color]} />
      {avatar.frame === "plain" ? null : <circle cx="50" cy="50" r="43" fill="none" stroke={outer} strokeWidth={avatar.frame === "beads" ? 3 : 1.4}
        strokeDasharray={avatar.frame === "beads" ? "0.1 9" : undefined} strokeLinecap="round" opacity=".75" />}
      {avatar.frame === "double" ? <circle cx="50" cy="50" r="39" fill="none" stroke={outer} strokeWidth="1" opacity=".55" /> : null}
      <polygon points={star(count, 36, broad ? 29 : 21)} fill="none" stroke={outer} strokeWidth="2.8" />
      <polygon points={star(count, broad ? 25 : 23, broad ? 17 : 11, Math.PI / count)} fill="none" stroke={inner} strokeWidth="2" />
      {avatar.core === "star" ? <polygon points={star(count, 11, 6)} fill={outer} />
        : avatar.core === "diamond" ? <polygon points={star(4, 12, 4.5)} fill={outer} />
          : <circle cx="50" cy="50" r={avatar.core === "disc" ? 6 : 7} fill={avatar.core === "disc" ? outer : "none"} stroke={outer} strokeWidth="2.6" />}
    </svg>
  );
}
