/**
 * How long after a finger is lifted its click is waited for (iOS sends none for some places). Longer than the 400 ms
 * within which iOS counts a timer's work as the tap's own (see `onPress`).
 */
const NO_CLICK_MS = 500;

/**
 * Tells of every press on the page, for an editor that saves and closes when something outside it is pressed. With a mouse
 * at once (pointerdown). A touch only once it is a tap: with its click, before the click reaches what was tapped. Not at
 * pointerdown, because
 * - iOS takes a tap for a mere hover, and sends no click, when something clickable appears between the touch and its click
 *   (WebKit's ContentChangeObserver): the closed editor's value did, so the tap on the next field was lost and needed a second;
 * - a finger put down to scroll the page is no tap: the editor stays.
 * Returns what stops it.
 */
export function onPress(pressed: (target: HTMLElement) => void): () => void {
  let touched: HTMLElement | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const settle = () => {
    clearTimeout(timer);
    const target = touched;
    touched = null;
    if (target) pressed(target);
  };
  const down = (e: PointerEvent) => {
    if (e.pointerType !== "touch" && e.pointerType !== "pen") return pressed(e.target as HTMLElement);
    settle(); // a tap before this one that got no click
    touched = e.target as HTMLElement;
  };
  const up = () => {
    if (!touched) return;
    clearTimeout(timer);
    timer = setTimeout(settle, NO_CLICK_MS);
  };
  // The browser took the touch for a scroll.
  const cancel = () => {
    clearTimeout(timer);
    touched = null;
  };
  document.addEventListener("pointerdown", down, true);
  document.addEventListener("pointerup", up, true);
  document.addEventListener("pointercancel", cancel, true);
  document.addEventListener("click", settle, true);
  return () => {
    clearTimeout(timer);
    document.removeEventListener("pointerdown", down, true);
    document.removeEventListener("pointerup", up, true);
    document.removeEventListener("pointercancel", cancel, true);
    document.removeEventListener("click", settle, true);
  };
}
