import type { Avatar } from "@/lib/avatar";

export const avatarColors: Record<Avatar["color"], string> = {
  blue: "#3b6fd4", teal: "#1f9e9a", green: "#4c9a4f", yellow: "#e6b422", orange: "#e07a2f", pink: "#d9608f", purple: "#7c5cc4", slate: "#64748b",
};

const INK = "#1c2333";
const WHITE = "#f6f4ef";

const faces: Record<Avatar["animal"], React.ReactNode> = {
  panda: <><circle cx="19" cy="21" r="8" fill={INK} /><circle cx="45" cy="21" r="8" fill={INK} /><ellipse cx="32" cy="37" rx="19" ry="17" fill={WHITE} />
    <ellipse cx="24" cy="35" rx="5.5" ry="7" fill={INK} transform="rotate(35 24 35)" /><ellipse cx="40" cy="35" rx="5.5" ry="7" fill={INK} transform="rotate(-35 40 35)" /></>,
  cat: <><path d="M14 30 16 10l14 11ZM50 30 48 10 34 21Z" fill="#8a8f9c" /><ellipse cx="32" cy="37" rx="19" ry="16" fill="#aab0bd" />
    <path d="M10 40l12 2M10 46l12-1M54 40l-12 2M54 46l-12-1" stroke={INK} strokeWidth="1" /></>,
  fox: <><path d="M13 32 15 9l16 13ZM51 32 49 9 33 22Z" fill="#c8561f" /><ellipse cx="32" cy="36" rx="19" ry="16" fill="#e8702e" />
    <path d="M14 40q8-1 18 12 10-13 18-12-6 14-18 14T14 40Z" fill={WHITE} /></>,
  bear: <><circle cx="18" cy="22" r="8" fill="#8a5a3b" /><circle cx="46" cy="22" r="8" fill="#8a5a3b" /><ellipse cx="32" cy="37" rx="19" ry="17" fill="#a06d49" />
    <ellipse cx="32" cy="44" rx="9" ry="7" fill="#e8cfae" /></>,
  rabbit: <><ellipse cx="23" cy="17" rx="6" ry="15" fill={WHITE} /><ellipse cx="41" cy="17" rx="6" ry="15" fill={WHITE} />
    <ellipse cx="23" cy="17" rx="2.5" ry="10" fill="#eaa6b6" /><ellipse cx="41" cy="17" rx="2.5" ry="10" fill="#eaa6b6" /><ellipse cx="32" cy="39" rx="18" ry="16" fill={WHITE} /></>,
  frog: <><circle cx="21" cy="24" r="9" fill="#7cc35a" /><circle cx="43" cy="24" r="9" fill="#7cc35a" /><ellipse cx="32" cy="39" rx="21" ry="15" fill="#7cc35a" />
    <circle cx="21" cy="24" r="5" fill={WHITE} /><circle cx="43" cy="24" r="5" fill={WHITE} /></>,
};

const hats: Record<Avatar["hat"], React.ReactNode> = {
  none: null,
  // The Uzbek skullcap: black, with the white pepper-pod pattern.
  doppi: <><path d="M17 23q2-16 15-16t15 16q-15-5-30 0Z" fill="#111827" /><path d="M23 17q5-2 4-7M32 16q4-3 0-7M41 17q-5-2-4-7" stroke={WHITE} strokeWidth="1.8" fill="none" strokeLinecap="round" /></>,
  cap: <><path d="M18 23q1-15 14-15t14 15Z" fill="#c43d3d" /><path d="M40 21q12-1 16 4-9 2-17 0Z" fill="#9e2f2f" /></>,
  beanie: <><path d="M17 23q1-17 15-17t15 17Z" fill="#2f4f8f" /><rect x="15" y="19" width="34" height="7" rx="3.5" fill="#e7e9ee" /><circle cx="32" cy="6" r="4" fill="#e7e9ee" /></>,
  crown: <path d="M19 23 17 7l9 8 6-11 6 11 9-8-2 16Z" fill="#f3c33c" stroke="#a87b12" strokeWidth="1.5" strokeLinejoin="round" />,
  headphones: <><path d="M12 38q-2-28 20-28t20 28" fill="none" stroke={INK} strokeWidth="4" /><rect x="7" y="32" width="10" height="15" rx="5" fill="#e5484d" /><rect x="47" y="32" width="10" height="15" rx="5" fill="#e5484d" /></>,
};

/** Decorative: whatever wraps it names the control. */
export function AvatarPicture({ avatar, size }: { avatar: Avatar; size: number }) {
  const frog = avatar.animal === "frog";
  const eyeY = frog ? 24 : avatar.animal === "rabbit" ? 37 : 35;
  const [left, right] = frog ? [21, 43] : [25, 39];
  return (
    <svg className="avatar-picture" width={size} height={size} viewBox="0 0 64 64" aria-hidden="true" focusable="false">
      <circle cx="32" cy="32" r="32" fill={avatarColors[avatar.color]} />
      {faces[avatar.animal]}
      <circle cx={left} cy={eyeY} r="2.8" fill={frog ? INK : "#fff"} /><circle cx={right} cy={eyeY} r="2.8" fill={frog ? INK : "#fff"} />
      {frog ? null : <><circle cx={left} cy={eyeY} r="1.6" fill={INK} /><circle cx={right} cy={eyeY} r="1.6" fill={INK} /></>}
      {frog ? <path d="M21 42q11 8 22 0" fill="none" stroke={INK} strokeWidth="2" strokeLinecap="round" />
        : <><ellipse cx="32" cy="42" rx="3" ry="2.2" fill={INK} /><path d="M27 46q5 4 5-1 0 5 5 1" fill="none" stroke={INK} strokeWidth="1.3" strokeLinecap="round" /></>}
      {avatar.glasses === "none" ? null : (
        <g fill={avatar.glasses === "shades" ? "#10141f" : "none"} stroke="#10141f" strokeWidth="1.8">
          <circle cx={left} cy={eyeY} r="6" /><circle cx={right} cy={eyeY} r="6" /><path d={`M${left + 6} ${eyeY}H${right - 6}`} />
        </g>
      )}
      {hats[avatar.hat]}
    </svg>
  );
}
