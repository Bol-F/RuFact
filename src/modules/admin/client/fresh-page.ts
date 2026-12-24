import { useEffect } from "react";

/** After signing out, the Back button must not bring up somebody's records from the browser's memory. */
export function useFreshPage() {
  useEffect(() => {
    const shown = (event: PageTransitionEvent) => { if (event.persisted) window.location.reload(); };
    window.addEventListener("pageshow", shown);
    return () => window.removeEventListener("pageshow", shown);
  }, []);
}
