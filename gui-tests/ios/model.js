// What iOS Safari does around text fields that no desktop engine does, put into the page before the app starts.
// Each rule is WebKit's own (file and function named), so the app is judged by them and not by what Chromium allows:
//
// 1. KEYBOARD. WKContentViewInteraction.mm `_elementDidFocus`: a focus brings the keyboard up only while the person is
//    interacting (inside the tap's own events), or when a field had the keyboard already (`_isChangingFocus`). Any other
//    focus() is a field with focus and no keyboard: "the first tap did nothing, I need a second one". A field blurred or
//    removed with no other taking over in the same task takes the keyboard down.
// 2. VIEWPORT. The window keeps its size; the visual viewport gets shorter, late (`kbDelay`), its events later still
//    (`eventDelay`), the pan (offsetTop) reported before the height.
// 3. REVEAL. `_zoomToRevealFocusedElement`: iOS pans to a field itself, but not for focus({ preventScroll: true }),
//    a transparent field or one under 4px² (`_updateSelectionAssistantSuppressionState`).
// 4. TAP OR HOVER. ContentChangeObserver.cpp: something clickable that becomes visible between the touch and its click makes
//    the tap a hover only: no mousedown, no click.
// 5. FINGER SCROLLING goes on after the finger is lifted (momentum), and may pan the visual viewport meanwhile. A script
//    that writes scrollTop then stops it: every write is recorded.
(() => {
  const opts = Object.assign({ kb: 380, kbDelay: 120, eventDelay: 0, steps: 1 }, window.__iosOptions);
  const S = { cover: 0, pan: 0 };
  const M = (window.__ios = { S, opts, log: [], writes: [], ups: 0, downs: 0, noKeyboard: 0, hoverTaps: [], frames: [], keyboard: false, finger: false, windowScrolls: 0 });
  const now = () => Math.round(performance.now());
  const log = (what, more = "") => M.log.push(`${now()} ${what}${more ? ` ${more}` : ""}`);
  const FIELD = "input:not([type=checkbox]):not([type=radio]):not([type=range]):not([type=button]):not([type=submit]):not([type=file]):not([type=hidden]), textarea, select, [contenteditable]:not([contenteditable=false])";
  const fieldOf = (el) => (el && el.nodeType === 1 && el.matches(FIELD) ? el : null);
  const name = (el) => (el ? `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ""}${typeof el.className === "string" && el.className ? `.${el.className.split(" ")[0]}` : ""}` : "none");

  // ---- the visual viewport -----------------------------------------------------------------------
  const vv = window.visualViewport;
  const proto = VisualViewport.prototype;
  Object.defineProperty(proto, "height", { configurable: true, get: () => window.innerHeight - S.cover });
  Object.defineProperty(proto, "offsetTop", { configurable: true, get: () => S.pan });
  Object.defineProperty(proto, "pageTop", { configurable: true, get: () => S.pan });
  const fire = (type) => setTimeout(() => vv.dispatchEvent(new Event(type)), opts.eventDelay);
  const setPan = (px) => {
    px = Math.max(0, Math.min(S.cover || opts.kb, Math.round(px)));
    if (px === S.pan) return;
    S.pan = px;
    log("pan", px);
    fire("scroll");
  };
  M.setPan = setPan;

  // ---- 1. the keyboard ---------------------------------------------------------------------------
  // In the task of the tap's own events (its microtasks too): React renders and runs layout effects there.
  let interacting = false;
  const channel = new MessageChannel();
  channel.port1.onmessage = () => (interacting = false);
  for (const type of ["touchend", "mousedown", "mouseup", "click"])
    window.addEventListener(type, (e) => {
      if (!e.isTrusted) return;
      interacting = true;
      channel.port2.postMessage(0);
    }, true);

  /** The field that has the keyboard (null: none has). */
  let owner = null;
  let quiet = false; // focused with preventScroll
  let timers = [];
  const later = (fn, ms) => timers.push(setTimeout(fn, ms));
  const clear = () => (timers.forEach(clearTimeout), (timers = []));
  const caretRect = () => {
    const sel = getSelection();
    if (!sel || !sel.rangeCount) return null;
    const r = document.createRange();
    let node = sel.focusNode;
    let offset = sel.focusOffset;
    r.setStart(node, offset);
    let box = [...r.getClientRects()].pop();
    if (!box && node.nodeType === 3 && node.length) {
      const at = Math.min(offset, node.length - 1);
      r.setStart(node, at);
      r.setEnd(node, at + 1);
      box = r.getClientRects()[0];
    }
    if (!box) {
      const el = node.nodeType === 1 ? node.childNodes[Math.min(offset, node.childNodes.length - 1)] ?? node : node.parentElement;
      box = (el.nodeType === 1 ? el : el.parentElement).getBoundingClientRect();
      box = { left: box.left, right: box.right, top: box.top, bottom: Math.min(box.bottom, box.top + 24) };
    }
    return { left: box.left, top: box.top, bottom: box.bottom };
  };
  M.caretRect = caretRect;
  const reveal = () => {
    if (!owner || quiet) return;
    const box = owner.getBoundingClientRect();
    if (box.width * box.height < 4 || getComputedStyle(owner).opacity === "0") return;
    const r = owner.isContentEditable ? caretRect() : box;
    if (r) setPan(S.pan + Math.max(0, r.bottom + 12 - (S.pan + window.innerHeight - opts.kb)));
  };
  const up = () => {
    if (M.keyboard) return;
    M.keyboard = true;
    M.ups++;
    log("keyboard up", name(owner));
    clear();
    later(reveal, opts.kbDelay - 10);
    for (let i = 1; i <= opts.steps; i++)
      later(() => {
        S.cover = Math.round((opts.kb * i) / opts.steps);
        log("viewport", window.innerHeight - S.cover);
        fire("resize");
      }, opts.kbDelay + (i - 1) * 40);
  };
  const down = (why) => {
    owner = null;
    if (!M.keyboard) return;
    M.keyboard = false;
    M.downs++;
    log("keyboard down", why);
    clear();
    later(() => {
      S.cover = 0;
      fire("resize");
    }, opts.kbDelay);
  };
  const focus0 = HTMLElement.prototype.focus;
  let asked = null;
  HTMLElement.prototype.focus = function (o) {
    asked = { el: this, quiet: !!(o && o.preventScroll) };
    try {
      return focus0.call(this, o);
    } finally {
      asked = null;
    }
  };
  document.addEventListener("focusin", (e) => {
    const el = fieldOf(e.target);
    if (!el) return;
    const granted = interacting || owner;
    log(granted ? "focus" : "focus WITHOUT keyboard", `${name(el)}${interacting ? " (tap)" : ""}`);
    if (!granted) return void M.noKeyboard++;
    owner = el;
    quiet = !!asked && asked.quiet;
    up();
  }, true);
  // Lost: blurred, or removed (no event for that), and nothing took over in that task.
  const lost = () => {
    if (!owner) return;
    if (owner.isConnected && document.activeElement === owner) return;
    if (fieldOf(document.activeElement)) return void (owner = document.activeElement);
    down(owner.isConnected ? "blurred" : "its field was removed");
  };
  document.addEventListener("focusout", () => setTimeout(lost, 0), true);
  const observeRemovals = () => new MutationObserver(() => owner && !owner.isConnected && setTimeout(lost, 0)).observe(document, { childList: true, subtree: true });
  observeRemovals();
  /** The keyboard's Done. */
  M.done = () => document.activeElement && document.activeElement.blur();
  // While typing iOS keeps the caret above the keyboard by panning, whatever lies over the page.
  document.addEventListener("input", () => requestAnimationFrame(() => M.keyboard && S.cover && ((quiet = false), reveal())), true);

  // ---- 4. a tap that shows something new is a hover ------------------------------------------------
  const CLICKABLE = "a[href], button, input, select, textarea, label, [role=button], [role=tab], [contenteditable=true]";
  const visible = (el) => el.getClientRects().length > 0 && el.checkVisibility({ visibilityProperty: true });
  const clickables = () => new Set([...document.querySelectorAll("*")].filter((el) => (el.onclick || el.matches(CLICKABLE)) && visible(el)));
  let before = null;
  let swallow = 0;
  window.addEventListener("pointerdown", (e) => e.isTrusted && e.pointerType === "touch" && (before = clickables()), true);
  for (const type of ["mousedown", "mouseup", "click"])
    window.addEventListener(type, (e) => {
      if (!e.isTrusted) return;
      if (type === "mousedown" && before) {
        const fresh = [...clickables()].filter((el) => !before.has(el));
        before = null;
        if (fresh.length) {
          swallow = performance.now() + 700;
          M.hoverTaps.push(fresh.slice(0, 3).map(name).join(", "));
          log("TAP TAKEN AS HOVER, new:", fresh.slice(0, 3).map(name).join(", "));
        }
      }
      if (performance.now() < swallow) {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (type === "click") swallow = 0;
      }
    }, true);

  // ---- 5. scrolling ------------------------------------------------------------------------------
  const top = Object.getOwnPropertyDescriptor(Element.prototype, "scrollTop");
  const rawScroll = (el, y) => top.set.call(el, y);
  const wrote = (el, from) => {
    const to = top.get.call(el);
    M.writes.push({ t: performance.now(), el: name(el), by: to - from, finger: M.finger });
    if (to !== from) log(M.finger ? "SCROLL WRITTEN UNDER THE FINGER" : "scroll written", `${name(el)} ${Math.round(from)} → ${Math.round(to)}`);
  };
  Object.defineProperty(Element.prototype, "scrollTop", { configurable: true, get: top.get, set(y) { const from = top.get.call(this); top.set.call(this, y); if (this.closest(".ws-pane__body")) wrote(this, from); } });
  for (const fn of ["scrollTo", "scrollBy", "scroll", "scrollIntoView"]) {
    const f0 = Element.prototype[fn];
    Element.prototype[fn] = function (...a) {
      const pane = this.closest(".ws-pane__body");
      const from = pane ? top.get.call(pane) : 0;
      const r = f0.apply(this, a);
      if (pane) wrote(pane, from);
      return r;
    };
    const w0 = window[fn];
    if (w0) window[fn] = (...a) => { if (M.keyboard) { M.windowScrolls++; log("WINDOW SCROLLED", fn); } return w0.apply(window, a); };
  }
  /** A scroll the person made, all at once. */
  M.scrollBy = (dy) => {
    const pane = [...document.querySelectorAll(".ws-pane--active .ws-pane__body")].pop();
    for (const type of ["touchstart", "touchmove"]) pane.dispatchEvent(new Event(type, { bubbles: true }));
    rawScroll(pane, pane.scrollTop + dy);
    pane.dispatchEvent(new Event("touchend", { bubbles: true }));
  };
  const frame = () => new Promise((r) => requestAnimationFrame(r));
  /**
   * A finger drags the pane by `dy`, lifts, and the pane glides on by `glide`. `pan`: the visual viewport is panned
   * along with it (as iOS does at the end of a pane). Returns how far the pane is from where the finger and its glide left it.
   */
  M.drag = async (dy, { glide = 0, pan = false, frames = 12 } = {}) => {
    const pane = [...document.querySelectorAll(".ws-pane--active .ws-pane__body")].pop();
    const target = document.elementFromPoint(innerWidth / 2, S.pan + 200) || pane;
    const touch = (type) => target.dispatchEvent(new Event(type, { bubbles: true, cancelable: true }));
    const pointer = (type) => target.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerType: "touch", clientX: innerWidth / 2, clientY: S.pan + 200 }));
    const max = () => pane.scrollHeight - pane.clientHeight;
    let want = pane.scrollTop;
    const step = async (by) => {
      want = Math.max(0, Math.min(max(), want + by));
      rawScroll(pane, want);
      if (pan) setPan(S.pan + (by > 0 ? 7 : -7));
      await frame();
    };
    M.finger = true;
    log("finger down");
    pointer("pointerdown");
    touch("touchstart");
    touch("touchmove");
    pointer("pointercancel"); // the browser took the gesture for a scroll
    for (let i = 0; i < frames; i++) {
      touch("touchmove");
      await step(dy / frames);
    }
    touch("touchend");
    log("finger up");
    for (let i = 0; i < 24 && glide; i++) await step(glide / 24);
    M.finger = false;
    const left = pane.scrollTop;
    log("scroll at rest", Math.round(left));
    return { want, left, off: Math.abs(want - left) };
  };

  // ---- what is seen, every frame -------------------------------------------------------------------
  M.seen = () => {
    const pane = [...document.querySelectorAll(".ws-pane--active .ws-pane__body")].pop();
    const bar = document.querySelector(".md-bar--keyboard");
    const shown = !!bar && bar.getClientRects().length > 0;
    const area = pane ? pane.getBoundingClientRect() : { top: 0, bottom: innerHeight };
    const bottom = Math.min(area.bottom, S.pan + innerHeight - S.cover, shown ? bar.getBoundingClientRect().top : Infinity);
    const free = { top: Math.max(area.top, S.pan), bottom };
    const active = document.activeElement;
    const editing = !!active && active.isContentEditable;
    const caret = editing ? caretRect() : null;
    return {
      t: performance.now(), scroll: pane ? pane.scrollTop : 0, max: pane ? pane.scrollHeight - pane.clientHeight : 0, keyboard: M.keyboard, cover: S.cover, focus: name(active), editing,
      field: !!fieldOf(active), caret, free, bar: shown ? bar.getBoundingClientRect().bottom : null, viewBottom: S.pan + innerHeight - S.cover,
      caretSeen: !!caret && caret.top >= free.top - 1 && caret.bottom <= free.bottom + 1,
      held: [...document.querySelectorAll("body > input[aria-hidden=true]")].length,
    };
  };
  /** The text around a point or the caret: tells whether the caret is where the tap was. */
  const around = (node, offset) => {
    const block = (node.nodeType === 1 ? node : node.parentElement).closest("p, li, h1, h2, h3, td, th, pre, blockquote") || node;
    const r = document.createRange();
    r.selectNodeContents(block);
    r.setEnd(node, offset);
    const at = r.toString().length;
    return { block: block.textContent.slice(0, 40), at };
  };
  M.textAt = (x, y) => {
    const r = document.caretRangeFromPoint ? document.caretRangeFromPoint(x, y) : null;
    return r && around(r.startContainer, r.startOffset);
  };
  M.caretText = () => {
    const s = getSelection();
    return s && s.focusNode ? around(s.focusNode, s.focusOffset) : null;
  };
  M.reset = () => {
    M.writes.length = 0;
    M.hoverTaps.length = 0;
    M.ups = M.downs = M.noKeyboard = M.windowScrolls = 0;
  };
})();
