"use client";

import { LogIn, Settings, UserRound } from "lucide-react";
import { useSyncExternalStore } from "react";
import { accountCopy } from "../copy/account-copy.ts";
import { signedInHere, subscribeSignedIn } from "../client/history-cloud.ts";
import { useAvatar } from "../client/useAvatar.ts";
import { AvatarPicture } from "./AvatarPicture.tsx";
import { useLanguage } from "#src/shared/ui/LanguageProvider.tsx";

const subscribe = () => () => undefined;
const accountOn = () => document.documentElement.dataset.account === "on";

export function useSignedIn() {
  const available = useSyncExternalStore(subscribe, accountOn, () => false);
  const signedIn = useSyncExternalStore(subscribeSignedIn, signedInHere, () => false);
  return { available, signedIn };
}

/** The phone header has no room for one more button, so its settings button shows the avatar of a signed-in person. */
export function ProfileIcon() {
  const { available, signedIn } = useSignedIn();
  const avatar = useAvatar();
  return available && signedIn && avatar ? <AvatarPicture avatar={avatar} size={34} /> : <Settings size={18} aria-hidden="true" />;
}

/**
 * Link to the account page: "Sign in" until signed in, then the person's avatar (`compact` shows only the picture).
 * Nothing when the server has account history switched off.
 */
export function SignInButton({ className, long = false, compact = false, picture = true }: { className: string; long?: boolean; compact?: boolean; picture?: boolean }) {
  const { locale } = useLanguage();
  const copy = accountCopy[locale];
  const { available, signedIn } = useSignedIn();
  const avatar = useAvatar();
  if (!available) return null;
  const iconOnly = signedIn && compact;
  return (
    // A full page load, so that the account page is rendered fresh.
    <a className={`focus-ring ${className}${signedIn ? " is-signed-in" : ""}${iconOnly ? " is-compact" : ""}`} href="/account"
      aria-label={iconOnly ? copy.link : undefined} title={iconOnly ? copy.link : undefined}>
      {!signedIn ? <LogIn size={17} aria-hidden="true" />
        : avatar && picture ? <AvatarPicture avatar={avatar} size={iconOnly ? 40 : 28} /> : <UserRound size={iconOnly ? 22 : 17} aria-hidden="true" />}
      {iconOnly ? null : signedIn ? long ? copy.link : copy.myAccount : long ? copy.signInLong : copy.signIn}
    </a>
  );
}
