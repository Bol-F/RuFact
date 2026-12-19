"use client";

import { LogIn, UserRound } from "lucide-react";
import { useSyncExternalStore } from "react";
import { accountCopy } from "@/lib/account-copy";
import { signedInHere } from "@/lib/history-cloud";
import { useLanguage } from "./LanguageProvider";

const subscribe = () => () => undefined;
const accountOn = () => document.documentElement.dataset.account === "on";

/** Link to the account page; nothing when the server has account history switched off. */
export function SignInButton({ className, long = false }: { className: string; long?: boolean }) {
  const { locale } = useLanguage();
  const copy = accountCopy[locale];
  const available = useSyncExternalStore(subscribe, accountOn, () => false);
  const signedIn = useSyncExternalStore(subscribe, signedInHere, () => false);
  if (!available) return null;
  const Icon = signedIn ? UserRound : LogIn;
  return (
    // A full page load, so that the sign-in page gets its own security policy.
    <a className={`focus-ring ${className}`} href="/account">
      <Icon size={17} aria-hidden="true" />
      {signedIn ? long ? copy.link : copy.myAccount : long ? copy.signInLong : copy.signIn}
    </a>
  );
}
