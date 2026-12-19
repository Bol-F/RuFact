"use client";

import { ArrowUpRight, UserRound } from "lucide-react";
import { useSyncExternalStore } from "react";
import { accountCopy } from "@/lib/account-copy";
import { useLanguage } from "./LanguageProvider";

/** Shown only when the server rendered the page with account history switched on. */
export function AccountLink() {
  const { locale } = useLanguage();
  const copy = accountCopy[locale];
  const available = useSyncExternalStore(() => () => undefined, () => document.documentElement.dataset.account === "on", () => false);
  if (!available) return null;
  return (
    <section className="settings-section" data-testid="profile-account">
      {/* A full page load, so that the sign-in page gets its own security policy. */}
      <a className="account-action focus-ring" href="/account"><UserRound size={18} aria-hidden="true" />{copy.link}<ArrowUpRight size={14} aria-hidden="true" /></a>
      <p>{copy.linkText}</p>
    </section>
  );
}
