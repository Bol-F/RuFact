import { useSyncExternalStore } from "react";
import { agreedHere, subscribeAgreement } from "./agreement.ts";

/** False on the server and until the page is running; a style rule hides the box before that. */
export const useAgreed = () => useSyncExternalStore(subscribeAgreement, agreedHere, () => false);
