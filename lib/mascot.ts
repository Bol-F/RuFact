/** The optional panda. It is off until the person adds it in the profile settings; the choice stays in this browser. */
export const MASCOT_STORAGE_KEY = "rufact.mascot";
export const MASCOT_EVENT = "rufact:mascot";
/** Dispatched with detail true/false while a check is running, so the mascot can look busy. */
export const CHECK_STATE_EVENT = "rufact:check-state";

export interface MascotSettings {
  on: boolean;
  size: "small" | "medium" | "large";
  side: "right" | "left";
  walk: boolean;
}

export const MASCOT_DEFAULTS: MascotSettings = { on: false, size: "medium", side: "right", walk: true };

/** Accepts only known values; anything else falls back to the default for that field. */
export function parseMascot(raw: string | null): MascotSettings {
  let value: unknown = null;
  try { value = raw ? JSON.parse(raw) : null; } catch { /* broken value: defaults */ }
  const v = value && typeof value === "object" ? value as Record<string, unknown> : {};
  return {
    on: v.on === true,
    size: v.size === "small" || v.size === "large" ? v.size : MASCOT_DEFAULTS.size,
    side: v.side === "left" ? "left" : MASCOT_DEFAULTS.side,
    walk: v.walk !== false,
  };
}

// Kept for this page when storage is blocked (private mode).
let memory: string | null = null;

export function readMascot(): MascotSettings {
  try { return parseMascot(window.localStorage.getItem(MASCOT_STORAGE_KEY) ?? memory); }
  catch { return parseMascot(memory); }
}

export function writeMascot(patch: Partial<MascotSettings>): void {
  const next = { ...readMascot(), ...patch };
  memory = JSON.stringify(next);
  try { window.localStorage.setItem(MASCOT_STORAGE_KEY, memory); } catch { /* this page only */ }
  window.dispatchEvent(new CustomEvent(MASCOT_EVENT));
}

export function subscribeMascot(onChange: (settings: MascotSettings) => void): () => void {
  const local = () => onChange(readMascot());
  const storage = (event: StorageEvent) => { if (event.key === MASCOT_STORAGE_KEY) onChange(readMascot()); };
  window.addEventListener(MASCOT_EVENT, local);
  window.addEventListener("storage", storage);
  return () => {
    window.removeEventListener(MASCOT_EVENT, local);
    window.removeEventListener("storage", storage);
  };
}

export const mascotCopy = {
  uz: {
    title: "Panda yordamchi", show: "Pandani ko‘rsatish", walk: "Panda yursin", size: "Panda o‘lchami", side: "Burchak",
    sizes: { small: "Kichik", medium: "O‘rta", large: "Katta" }, sides: { right: "O‘ng", left: "Chap" },
    note: "Panda pastki burchakda turadi, chat sahifasida va matn yozayotganingizda yashirinadi. Sozlama shu brauzerda saqlanadi.",
    remove: "Pandani olib tashlash", wave: "Panda bilan salomlashish",
  },
  ru: {
    title: "Панда-помощник", show: "Показывать панду", walk: "Панда гуляет", size: "Размер панды", side: "Угол",
    sizes: { small: "Маленькая", medium: "Средняя", large: "Большая" }, sides: { right: "Справа", left: "Слева" },
    note: "Панда сидит в нижнем углу, прячется на странице чата и пока вы набираете текст. Настройка хранится в этом браузере.",
    remove: "Убрать панду", wave: "Поздороваться с пандой",
  },
  en: {
    title: "Panda companion", show: "Show the panda", walk: "Panda walks", size: "Panda size", side: "Corner",
    sizes: { small: "Small", medium: "Medium", large: "Large" }, sides: { right: "Right", left: "Left" },
    note: "The panda stays in the lower corner and hides on the chat page and while you type. The setting is kept in this browser.",
    remove: "Remove the panda", wave: "Say hello to the panda",
  },
};
