/**
 * How long the keyboard is held at most for an editor that doesn't take it (a failed load): then let go. Long: the first
 * time, the editor is loaded, read and made before it takes focus, which on a phone may take seconds; let go before
 * then, the keyboard went and the editor's own focus came too late for iOS (the first tap needed a second one).
 */
const HOLD_MS = 15000;

/** The stand-in's size: a line of text's caret. iOS shows no caret for a transparent field or one under 4px². */
const WIDTH = 2;
const HEIGHT = 20;

let held: { input: HTMLInputElement; timer: ReturnType<typeof setTimeout> } | null = null;

/** Whether a press belongs to the field the keyboard is held for (its editor, or what stands in for it while it loads). */
const inEditor = (e: Event) => e.target instanceof Element && !!e.target.closest(".field-editor, .md-field");

/**
 * Brings up the on-screen keyboard now, in the tap that starts editing, for an editor that only takes focus once it has
 * loaded (the Markdown editor: loaded on use, made asynchronously). iOS shows its keyboard only for a focus during the
 * tap itself, or one that takes over from a field that has it: the editor's own focus came too late, so it opened without
 * one and needed a second tap. A text input at the tap, of which only the caret shows, is focused now; the editor's focus
 * later moves the keyboard to it (`letGoOfKeyboard`), with what was typed meanwhile (`heldText`). Touch screens only: a
 * mouse needs no keyboard.
 */
export function holdKeyboard(at?: { clientX: number; clientY: number }) {
  if (typeof window === "undefined" || !window.matchMedia?.("(hover: none) and (pointer: coarse)").matches) return;
  letGoOfKeyboard();
  const input = document.createElement("input");
  input.setAttribute("aria-hidden", "true");
  input.autocomplete = "off";
  input.tabIndex = -1;
  // At the tap (iOS scrolls a focused field into view: there it already is); 16px, or iOS zooms in on it.
  Object.assign(input.style, {
    position: "fixed",
    left: `${at?.clientX ?? 0}px`,
    top: `${(at?.clientY ?? HEIGHT / 2) - HEIGHT / 2}px`,
    width: `${WIDTH}px`,
    height: `${HEIGHT}px`,
    fontSize: "16px",
    color: "transparent",
    background: "transparent",
    border: "0",
    outline: "0",
    padding: "0",
    pointerEvents: "none",
  });
  document.body.append(input);
  input.focus({ preventScroll: true });
  held = { input, timer: setTimeout(letGoOfKeyboard, HOLD_MS) };
  document.addEventListener("pointerdown", onPointerDown, true);
  document.addEventListener("mousedown", onMouseDown, true);
}

// Another tap before the editor took it: elsewhere (editing cancelled, another field) it lets go; an impatient one on the
// field itself neither lets go nor takes the focus from the input.
function onPointerDown(e: Event) {
  if (!inEditor(e)) letGoOfKeyboard();
}
function onMouseDown(e: Event) {
  if (inEditor(e)) e.preventDefault();
}

/** What was typed while the editor loaded, for the editor to take over. */
export function heldText(): string {
  return held?.input.value ?? "";
}

/** The editor has focus (or won't take it): the held keyboard's input goes. */
export function letGoOfKeyboard() {
  if (!held) return;
  document.removeEventListener("pointerdown", onPointerDown, true);
  document.removeEventListener("mousedown", onMouseDown, true);
  clearTimeout(held.timer);
  held.input.remove();
  held = null;
}
