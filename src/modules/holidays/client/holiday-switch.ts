/** The visitor's own choice. Decorations are on until somebody switches them off; the choice stays in this browser. */
const KEY = "rufact.holidays";
const CHANGED = "rufact:holidays";

// Kept for this page when storage is blocked (private mode).
let memory: string | null = null;

export function decorationsWanted(): boolean {
  try { return (window.localStorage.getItem(KEY) ?? memory) !== "off"; } catch { return memory !== "off"; }
}

export function setDecorationsWanted(wanted: boolean) {
  memory = wanted ? "on" : "off";
  try { window.localStorage.setItem(KEY, memory); } catch { /* This page only. */ }
  window.dispatchEvent(new Event(CHANGED));
}

export function subscribeDecorationsWanted(listener: () => void) {
  const storage = (event: StorageEvent) => { if (event.key === KEY) listener(); };
  window.addEventListener(CHANGED, listener);
  window.addEventListener("storage", storage);
  return () => {
    window.removeEventListener(CHANGED, listener);
    window.removeEventListener("storage", storage);
  };
}
