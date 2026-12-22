"use client";

import { PawPrint } from "lucide-react";
import { useMascot } from "../client/useMascot.ts";
import { mascotCopy, writeMascot } from "../client/mascot.ts";
import { useLanguage } from "#src/shared/ui/LanguageProvider.tsx";

const sizes = ["small", "medium", "large"] as const;
const sides = ["left", "right"] as const;

export function MascotSettings() {
  const { locale } = useLanguage();
  const copy = mascotCopy[locale];
  const settings = useMascot();

  return (
    <section className="settings-section" aria-labelledby="mascot-title" data-testid="profile-mascot">
      <h2 id="mascot-title"><PawPrint size={18} aria-hidden="true" />{copy.title}</h2>
      <label className="profile-toggle">
        {copy.show}
        <input type="checkbox" data-testid="profile-mascot-on" checked={settings.on} onChange={event => writeMascot({ on: event.target.checked })} />
      </label>
      <label className="profile-toggle">
        {copy.walk}
        <input type="checkbox" checked={settings.walk} disabled={!settings.on} onChange={event => writeMascot({ walk: event.target.checked })} />
      </label>
      <fieldset className="setting-row" disabled={!settings.on}>
        <legend>{copy.size}</legend>
        <div className="setting-options">
          {sizes.map(value => (
            <label key={value}>
              <input type="radio" className="sr-only" name="mascot-size" value={value} checked={settings.size === value} onChange={() => writeMascot({ size: value })} />
              <span>{copy.sizes[value]}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <fieldset className="setting-row" disabled={!settings.on}>
        <legend>{copy.side}</legend>
        <div className="setting-options">
          {sides.map(value => (
            <label key={value}>
              <input type="radio" className="sr-only" name="mascot-side" value={value} checked={settings.side === value} onChange={() => writeMascot({ side: value })} />
              <span>{copy.sides[value]}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <p>{copy.note}</p>
    </section>
  );
}
