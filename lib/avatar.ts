/** The profile picture: an original animal drawn from a few parts. The choice stays in this browser. */
export const AVATAR_STORAGE_KEY = "rufact.avatar";
export const AVATAR_EVENT = "rufact:avatar";

export const avatarOptions = {
  animal: ["panda", "cat", "fox", "bear", "rabbit", "frog"],
  color: ["blue", "teal", "green", "yellow", "orange", "pink", "purple", "slate"],
  hat: ["none", "doppi", "cap", "beanie", "crown", "headphones"],
  glasses: ["none", "round", "shades"],
} as const;

export type AvatarPart = keyof typeof avatarOptions;
export type Avatar = { [K in AvatarPart]: (typeof avatarOptions)[K][number] };

export const AVATAR_DEFAULTS: Avatar = { animal: "panda", color: "blue", hat: "none", glasses: "none" };

/** Accepts only known values; anything else falls back to the default for that part. */
export function parseAvatar(raw: string | null): Avatar {
  let value: unknown = null;
  try { value = raw ? JSON.parse(raw) : null; } catch { /* broken value: defaults */ }
  const stored = value && typeof value === "object" ? value as Record<string, unknown> : {};
  return Object.fromEntries((Object.keys(avatarOptions) as AvatarPart[]).map(part => [part,
    (avatarOptions[part] as readonly unknown[]).includes(stored[part]) ? stored[part] : AVATAR_DEFAULTS[part],
  ])) as Avatar;
}

// Kept for this page when storage is blocked (private mode).
let memory: string | null = null;

/** The stored text, which React can compare between renders. */
export function storedAvatar(): string | null {
  try { return window.localStorage.getItem(AVATAR_STORAGE_KEY) ?? memory; } catch { return memory; }
}

export function writeAvatar(patch: Partial<Avatar>): void {
  memory = JSON.stringify({ ...parseAvatar(storedAvatar()), ...patch });
  try { window.localStorage.setItem(AVATAR_STORAGE_KEY, memory); } catch { /* this page only */ }
  window.dispatchEvent(new CustomEvent(AVATAR_EVENT));
}

export function subscribeAvatar(onChange: () => void): () => void {
  window.addEventListener(AVATAR_EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(AVATAR_EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}

export const avatarCopy = {
  uz: {
    title: "Profil rasmi", note: "Tanlov shu brauzerda saqlanadi.",
    parts: { animal: "Hayvon", color: "Rang", hat: "Bosh kiyim", glasses: "Ko‘zoynak" },
    values: { panda: "Panda", cat: "Mushuk", fox: "Tulki", bear: "Ayiq", rabbit: "Quyon", frog: "Qurbaqa",
      blue: "Ko‘k", teal: "Feruza", green: "Yashil", yellow: "Sariq", orange: "To‘q sariq", pink: "Pushti", purple: "Binafsha", slate: "Kulrang",
      none: "Yo‘q", doppi: "Do‘ppi", cap: "Kepka", beanie: "Shapka", crown: "Toj", headphones: "Quloqchin", round: "Dumaloq", shades: "Qora" },
  },
  ru: {
    title: "Аватар", note: "Выбор хранится в этом браузере.",
    parts: { animal: "Животное", color: "Цвет", hat: "Головной убор", glasses: "Очки" },
    values: { panda: "Панда", cat: "Кот", fox: "Лиса", bear: "Медведь", rabbit: "Заяц", frog: "Лягушка",
      blue: "Синий", teal: "Бирюзовый", green: "Зелёный", yellow: "Жёлтый", orange: "Оранжевый", pink: "Розовый", purple: "Фиолетовый", slate: "Серый",
      none: "Нет", doppi: "Тюбетейка", cap: "Кепка", beanie: "Шапка", crown: "Корона", headphones: "Наушники", round: "Круглые", shades: "Тёмные" },
  },
  en: {
    title: "Avatar", note: "Your choice is kept in this browser.",
    parts: { animal: "Animal", color: "Colour", hat: "Hat", glasses: "Glasses" },
    values: { panda: "Panda", cat: "Cat", fox: "Fox", bear: "Bear", rabbit: "Rabbit", frog: "Frog",
      blue: "Blue", teal: "Teal", green: "Green", yellow: "Yellow", orange: "Orange", pink: "Pink", purple: "Purple", slate: "Grey",
      none: "None", doppi: "Doppi", cap: "Cap", beanie: "Beanie", crown: "Crown", headphones: "Headphones", round: "Round", shades: "Sunglasses" },
  },
};
