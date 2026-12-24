"use client";

import { ErrorScreen } from "#src/modules/site/ui/ErrorScreen.tsx";

/** Next.js shows this in place of a page that broke. "Not found" uses it too, so that every page carries this code once. */
export default function PageError({ retry }: { retry?: () => void }) {
  return <ErrorScreen onRetry={retry} />;
}
