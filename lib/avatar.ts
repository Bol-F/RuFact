/**
 * The profile picture: a girih rosette, the star geometry of Uzbek tilework, built from a few parts. The server
 * gives each account one random combination that no other account has; it cannot be changed.
 */
export const avatarOptions = {
  color: ["navy", "blue", "graphite", "teal", "burgundy", "forest", "plum", "umber"],
  points: ["6", "8", "10", "12"],
  star: ["sharp", "broad"],
  frame: ["ring", "double", "beads", "plain"],
  core: ["star", "diamond", "disc", "hoop"],
  metal: ["gold-ivory", "ivory-gold", "ivory", "gold"],
} as const;

export type AvatarPart = keyof typeof avatarOptions;
export type Avatar = { [K in AvatarPart]: (typeof avatarOptions)[K][number] };

const parts = Object.keys(avatarOptions) as AvatarPart[];
export const AVATAR_COMBINATIONS = parts.reduce((total, part) => total * avatarOptions[part].length, 1);

/** Stored as words, not numbers, so adding options later never changes anyone's picture. */
export const avatarCode = (avatar: Avatar) => parts.map(part => avatar[part]).join(".");

/** Null unless every part is known: a made-up default could be somebody else's picture. */
export function parseAvatar(code: unknown): Avatar | null {
  const values = typeof code === "string" ? code.split(".") : [];
  if (values.length !== parts.length || !parts.every((part, index) => (avatarOptions[part] as readonly string[]).includes(values[index]))) return null;
  return Object.fromEntries(parts.map((part, index) => [part, values[index]])) as Avatar;
}

export function randomAvatar(pick: (choices: number) => number): Avatar {
  return Object.fromEntries(parts.map(part => [part, avatarOptions[part][pick(avatarOptions[part].length)]])) as Avatar;
}
