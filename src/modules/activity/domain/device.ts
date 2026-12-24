import { plainName } from "#src/shared/plain-name.ts";

export const DEVICE_KINDS = ["computer", "phone", "tablet"] as const;
export type DeviceKind = (typeof DEVICE_KINDS)[number];

/** What the panel shows about a browser. The full text the browser sends is never kept. */
export interface Device {
  /** Name and main version, such as "Chrome 143". */
  browser?: string;
  system?: string;
  kind: DeviceKind;
  /** Only when the browser itself names the phone. */
  model?: string;
}

// The order matters: most browsers also call themselves Chrome, and Chrome calls itself Safari.
const BROWSERS: [name: string, pattern: RegExp][] = [
  ["Telegram", /Telegram-(?:Android|iOS)\/(\d+)/u],
  ["Yandex Browser", /YaBrowser\/(\d+)/u],
  ["Edge", /Edg(?:e|A|iOS)?\/(\d+)/u],
  ["Opera", /(?:OPR|OPT|OPiOS)\/(\d+)/u],
  ["Samsung Internet", /SamsungBrowser\/(\d+)/u],
  ["UC Browser", /UCBrowser\/(\d+)/u],
  ["Mi Browser", /MiuiBrowser\/(\d+)/u],
  ["Firefox", /(?:Firefox|FxiOS)\/(\d+)/u],
  ["Chrome", /(?:Chrome|CriOS)\/(\d+)/u],
  ["Safari", /Version\/(\d+)[\d.]* (?:Mobile\/\w+ )?Safari\//u],
];

const SYSTEMS: [name: string, pattern: RegExp][] = [
  ["iOS", /iPhone|iPod/u],
  ["iPadOS", /iPad/u],
  ["Android", /Android/u],
  ["Windows", /Windows/u],
  ["ChromeOS", /CrOS/u],
  ["macOS", /Macintosh/u],
  ["Linux", /Linux|X11/u],
];

/** Reads the browser's own description of itself. Anything unknown stays out instead of being guessed. */
export function readDevice(userAgent: string | null, model?: unknown): Device {
  const text = (userAgent ?? "").slice(0, 600);
  const system = SYSTEMS.find(([, pattern]) => pattern.test(text))?.[0];
  const known = BROWSERS.flatMap(([name, pattern]) => {
    const version = pattern.exec(text)?.[1];
    return version ? [`${name} ${version.slice(0, 4)}`] : [];
  })[0];
  // An Android tablet leaves out the word "Mobile". A new iPad calls itself a Mac and cannot be told apart.
  const kind = system === "iPadOS" || (system === "Android" && !/Mobile/u.test(text)) ? "tablet"
    : system === "iOS" || system === "Android" ? "phone" : "computer";
  const phone = kind === "computer" ? undefined : plainName(model, 40);
  return { kind, ...(known && { browser: known }), ...(system && { system }), ...(phone && { model: phone }) };
}
