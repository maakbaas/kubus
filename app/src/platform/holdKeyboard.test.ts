// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { heldText, holdKeyboard, letGoOfKeyboard } from "./holdKeyboard";

const held = () => document.querySelectorAll('body > input[aria-hidden="true"]');

describe("the keyboard held for a Markdown editor that is still loading", () => {
  afterEach(() => {
    letGoOfKeyboard();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });
  const touch = (on: boolean) => vi.stubGlobal("matchMedia", (q: string) => ({ matches: on && q.includes("hover: none") }));

  it("on a touch screen an unseen input at the tap has focus until the editor takes it", () => {
    touch(true);
    holdKeyboard({ clientX: 10, clientY: 20 });
    expect(held()).toHaveLength(1);
    expect(document.activeElement).toBe(held()[0]);
    letGoOfKeyboard();
    expect(held()).toHaveLength(0);
  });

  it("lets go at another tap, or after a long while (an editor that never came)", () => {
    touch(true);
    vi.useFakeTimers();
    holdKeyboard();
    document.dispatchEvent(new Event("pointerdown"));
    expect(held()).toHaveLength(0);
    holdKeyboard();
    vi.advanceTimersByTime(10_000);
    expect(held()).toHaveLength(1);
    vi.advanceTimersByTime(6_000);
    expect(held()).toHaveLength(0);
  });

  it("keeps it at a second tap on the field itself, and what is typed meanwhile", () => {
    touch(true);
    document.body.innerHTML = '<div class="md-field"><p>text</p></div>';
    const text = document.querySelector("p")!;
    holdKeyboard();
    text.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    const press = new Event("mousedown", { bubbles: true, cancelable: true });
    text.dispatchEvent(press);
    expect(press.defaultPrevented).toBe(true); // the input keeps its focus
    (held()[0] as HTMLInputElement).value = "typed";
    expect(heldText()).toBe("typed");
    letGoOfKeyboard();
    expect(heldText()).toBe("");
  });

  it("with a mouse nothing is held", () => {
    touch(false);
    holdKeyboard();
    expect(held()).toHaveLength(0);
  });
});
