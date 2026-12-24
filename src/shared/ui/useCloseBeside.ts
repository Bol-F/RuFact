import { useRef, type MouseEvent, type PointerEvent } from "react";

/**
 * Closes a dialog that fills the screen when somebody clicks beside its card. Not when the finger or the button goes down:
 * the rest of the same tap would then reach whatever lies under the dialog. A drag that began inside, for example to
 * select text, closes nothing.
 */
export function useCloseBeside(onClose: () => void) {
  const beganBeside = useRef(false);
  return {
    onPointerDown: (event: PointerEvent<HTMLElement>) => { beganBeside.current = event.target === event.currentTarget; },
    onClick: (event: MouseEvent<HTMLElement>) => { if (beganBeside.current && event.target === event.currentTarget) onClose(); },
  };
}
