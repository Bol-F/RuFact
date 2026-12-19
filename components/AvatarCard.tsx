"use client";

import { parseAvatar } from "@/lib/avatar";
import { AvatarPicture } from "./AvatarPicture";
import { useLanguage } from "./LanguageProvider";

const copy = {
  uz: { title: "Profil rasmingiz", note: "Hisobingizga tasodifiy berilgan. U faqat sizniki va o‘zgartirilmaydi." },
  ru: { title: "Ваш аватар", note: "Выдан вашему аккаунту случайно. Он только ваш и не меняется." },
  en: { title: "Your avatar", note: "Given to your account at random. It is yours only and cannot be changed." },
};

export function AvatarCard({ code }: { code?: string }) {
  const { locale } = useLanguage();
  const avatar = parseAvatar(code);
  if (!avatar) return null;
  return (
    <section className="account-panel avatar-card" aria-labelledby="avatar-title">
      <h2 id="avatar-title">{copy[locale].title}</h2>
      <AvatarPicture avatar={avatar} size={128} />
      <p>{copy[locale].note}</p>
    </section>
  );
}
