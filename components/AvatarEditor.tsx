"use client";

import { avatarCopy, avatarOptions, writeAvatar, type AvatarPart } from "@/lib/avatar";
import { useAvatar } from "@/hooks/useAvatar";
import { avatarColors, AvatarPicture } from "./AvatarPicture";
import { useLanguage } from "./LanguageProvider";

export function AvatarEditor() {
  const { locale } = useLanguage();
  const copy = avatarCopy[locale];
  const avatar = useAvatar();

  return (
    <section className="account-panel avatar-editor" aria-labelledby="avatar-title">
      <h2 id="avatar-title">{copy.title}</h2>
      <AvatarPicture avatar={avatar} size={128} />
      {(Object.keys(avatarOptions) as AvatarPart[]).map(part => (
        <fieldset key={part}>
          <legend>{copy.parts[part]}</legend>
          <div>
            {avatarOptions[part].map(value => (
              <label key={value} title={copy.values[value]}>
                <input type="radio" className="sr-only" name={`avatar-${part}`} value={value} checked={avatar[part] === value}
                  onChange={() => writeAvatar({ [part]: value })} />
                {part === "color"
                  ? <span className="avatar-swatch" style={{ background: avatarColors[value as keyof typeof avatarColors] }}><span className="sr-only">{copy.values[value]}</span></span>
                  : <span className="avatar-choice"><AvatarPicture avatar={{ ...avatar, [part]: value }} size={48} /><span className="sr-only">{copy.values[value]}</span></span>}
              </label>
            ))}
          </div>
        </fieldset>
      ))}
      <p>{copy.note}</p>
    </section>
  );
}
