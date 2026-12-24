import { useRouter } from "next/navigation";
import { useEffect } from "react";

/**
 * After signing out, the Back button must not bring up somebody's records. Next keeps the pages that were left through a
 * link in its memory, so leaving this page empties it. The browser keeps whole pages that were left in another way.
 */
export function useFreshPage() {
  const { refresh } = useRouter();
  useEffect(() => () => refresh(), [refresh]);
  useEffect(() => {
    const shown = (event: PageTransitionEvent) => { if (event.persisted) window.location.reload(); };
    window.addEventListener("pageshow", shown);
    return () => window.removeEventListener("pageshow", shown);
  }, []);
}
