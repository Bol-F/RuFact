"use client";

import { useSyncExternalStore } from "react";
import { DEFAULT_LOCALE, localeTags } from "#src/shared/i18n/i18n.ts";
import { errorCopy } from "#src/modules/site/copy/error-copy.ts";
import { savedLocale } from "#src/shared/client/saved-locale.ts";

const subscribe = () => () => {};
const style = `
body { margin: 0; min-width: 320px; min-height: 100dvh; display: grid; align-items: center; background: #12223d; color: #fff; font: 1.0625rem/1.6 system-ui, sans-serif; }
main { box-sizing: border-box; width: min(100%, 1080px); margin-inline: auto; padding: 32px 24px; }
h1 { margin: 24px 0 12px; font-size: clamp(2rem, 4vw, 3rem); font-weight: 700; line-height: 1.1; letter-spacing: -.03em; }
p { margin: 0; max-width: 60ch; color: #b9c3d6; }
b { font-size: 1.5rem; }
button { min-height: 50px; margin-top: 28px; padding: 0 28px; border: 0; border-radius: 999px; background: #c6a867; color: #12223d; font: inherit; font-weight: 600; cursor: pointer; }
button:focus-visible { outline: 2px solid #fff; outline-offset: 3px; }`;

/** Replaces the whole site when its frame breaks, so it borrows nothing from it: no header, no stylesheet, no font. */
export default function GlobalError() {
  const locale = useSyncExternalStore(subscribe, savedLocale, () => DEFAULT_LOCALE);
  const { failed, again } = errorCopy[locale];
  return (
    <html lang={localeTags[locale]}>
      <head>
        <title>{`RuFact · ${failed.title}`}</title>
        <style dangerouslySetInnerHTML={{ __html: style }} />
      </head>
      <body>
        <main>
          <b>RuFact</b>
          <h1>{failed.title}</h1>
          <p>{failed.text}</p>
          <button type="button" onClick={() => window.location.reload()}>{again}</button>
        </main>
      </body>
    </html>
  );
}
