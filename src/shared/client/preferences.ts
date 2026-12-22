import { isSearchTopic, type SearchTopic } from "../../../lib/search-topics.ts";

export const PREFERENCES_STORAGE_KEY = "rufact.preferences.v1";
export const LEGACY_TEXT_SIZE_KEY = "rufact.text-size.v1";
export const FONT_STYLES = ["original", "sans", "serif"] as const;
export const TEXT_SIZES = ["normal", "large", "larger"] as const;
/** Colour theme. It is chosen by the person and never follows the interface language. */
export const THEMES = ["system", "light", "dark"] as const;
/** Browser UI colours (the --navy band at the top of every page) for each resolved theme. */
export const THEME_COLORS = { light: "#12223d", dark: "#16233c" } as const;
export interface Preferences {
  font: (typeof FONT_STYLES)[number];
  textSize: (typeof TEXT_SIZES)[number];
  theme: (typeof THEMES)[number];
  topic: SearchTopic;
}
export const DEFAULT_PREFERENCES: Readonly<Preferences> = Object.freeze({ font: "original", textSize: "normal", theme: "system", topic: "general" });

export function parsePreferences(raw: string | null, legacySize?: string | null): Preferences {
  const defaults = { ...DEFAULT_PREFERENCES };
  if (TEXT_SIZES.includes(legacySize as Preferences["textSize"])) defaults.textSize = legacySize as Preferences["textSize"];
  if (!raw || raw.length > 2048) return defaults;
  try {
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== "object" || Array.isArray(value)) return defaults;
    const data = value as Record<string, unknown>;
    if (data.version !== 1) return defaults;
    return {
      font: FONT_STYLES.includes(data.font as Preferences["font"]) ? data.font as Preferences["font"] : defaults.font,
      textSize: TEXT_SIZES.includes(data.textSize as Preferences["textSize"]) ? data.textSize as Preferences["textSize"] : defaults.textSize,
      // The retired regional palettes ("design") fall back to the system theme.
      theme: THEMES.includes(data.theme as Preferences["theme"]) ? data.theme as Preferences["theme"] : defaults.theme,
      topic: isSearchTopic(data.topic) ? data.topic : defaults.topic,
    };
  } catch { return defaults; }
}

export function serializePreferences(preferences: Preferences) {
  // Keep the device store bounded and strip any unknown/injected properties.
  const clean = parsePreferences(JSON.stringify({ ...preferences, version: 1 }));
  return JSON.stringify({ version: 1, ...clean });
}

/**
 * Runs before the first paint (see src/app/layout.tsx) so a saved theme, reading
 * font or text size never flashes. It only copies allow-listed values.
 */
export const PREFERENCES_BOOT_SCRIPT = `(function(){try{var d=document.documentElement,s=localStorage,p=null;try{p=JSON.parse(s.getItem(${JSON.stringify(PREFERENCES_STORAGE_KEY)})||"null")}catch(e){}if(!p||typeof p!=="object"||p.version!==1)p={};var a=function(n,v,l){if(typeof v==="string"&&l.indexOf(v)>=0)d.setAttribute(n,v)};a("data-theme",p.theme,${JSON.stringify(THEMES)});a("data-font",p.font,${JSON.stringify(FONT_STYLES)});var z=${JSON.stringify(TEXT_SIZES)};a("data-text-size",z.indexOf(p.textSize)>=0?p.textSize:s.getItem(${JSON.stringify(LEGACY_TEXT_SIZE_KEY)}),z)}catch(e){}})()`;
