// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { onPress } from "./pressOutside";

describe("a press outside an editor", () => {
  let pressed: ReturnType<typeof vi.fn<(target: HTMLElement) => void>>;
  let stop: () => void;
  beforeEach(() => {
    vi.useFakeTimers();
    pressed = vi.fn();
    stop = onPress(pressed);
  });
  afterEach(() => {
    stop();
    vi.useRealTimers();
  });
  const send = (type: string, pointerType?: string) => document.body.dispatchEvent(Object.assign(new Event(type, { bubbles: true }), { pointerType }));

  it("with a mouse counts at once", () => {
    send("pointerdown", "mouse");
    send("click");
    expect(pressed).toHaveBeenCalledTimes(1);
  });

  // iOS drops the click of a tap when something clickable shows up before it: nothing may happen until then.
  it("of a finger counts with its click, once, before what was tapped gets it", () => {
    const order: string[] = [];
    pressed.mockImplementation(() => void order.push("pressed"));
    const clicked = () => order.push("clicked");
    document.body.addEventListener("click", clicked);
    send("pointerdown", "touch");
    send("pointerup", "touch");
    expect(pressed).not.toHaveBeenCalled();
    send("click");
    vi.advanceTimersByTime(2000);
    expect(order).toEqual(["pressed", "clicked"]);
    document.body.removeEventListener("click", clicked);
  });

  it("of a finger without a click counts a moment later; one that scrolls doesn't count", () => {
    send("pointerdown", "touch");
    send("pointerup", "touch");
    vi.advanceTimersByTime(400); // within iOS's own wait for the tap
    expect(pressed).not.toHaveBeenCalled();
    vi.advanceTimersByTime(200);
    expect(pressed).toHaveBeenCalledTimes(1);
    send("pointerdown", "touch");
    send("pointercancel", "touch");
    vi.advanceTimersByTime(2000);
    expect(pressed).toHaveBeenCalledTimes(1);
  });
});
