// The scenarios of run.mjs: every place Markdown is edited, tapped, typed in and scrolled as on an iPhone.

const PARAGRAPHS = 45;
/** A long text of telling paragraphs, so a caret in the wrong one shows. */
export const LONG = Array.from({ length: PARAGRAPHS }, (_, i) =>
  i % 9 === 4 ? `## Heading ${i}` : i % 9 === 7 ? `- item ${i} one\n- item ${i} two` : `Paragraph ${i} starts here and goes on with **some bold** words of number ${i} until it wraps over two or three lines on a phone.`,
).join("\n\n");
const SHORT = "A short note with a [link](https://example.com) and **bold** text in it.\n\n- [ ] a task\n\nIts last line.";

const spec = {
  collections: [{
    key: "books", name: "Book", plural: "Books", icon: "Book",
    fields: [
      { key: "title", name: "Title", kind: "string" },
      { key: "notes", name: "Notes", kind: "markdown" },
      { key: "more", name: "More", kind: "markdown" },
      { key: "ai", name: "Summary", kind: "ai", code: "Describe {{ $item.Title }}", output: "markdown" },
      { key: "count", name: "Count", kind: "number" },
    ],
    items: [
      { key: "long", values: { title: "Long", notes: LONG, more: SHORT, count: 3 } },
      { key: "short", values: { title: "Short", notes: SHORT, more: "Second field.", ai: "A summary **written** by AI.", count: 3 } },
      { key: "empty", values: { title: "Empty", count: 3 } },
    ],
    views: [
      { name: "All", blocks: [{ kind: "table", layout: { fields: ["title", "notes", "count"] } }] },
      { name: "Text", blocks: [{ kind: "markdown", title: "About", options: { text: LONG } }] },
    ],
  }],
  dashboards: [{ key: "d", name: "Dash", tabs: [{ name: "One", blocks: [{ kind: "markdown", title: "Note", collection: "books", options: { text: SHORT } }] }] }],
};

/** Whether `at` is an edge of the word tapped: in text already being edited iOS itself places the caret there. */
const wordEdge = (want, at) => {
  const before = want.block.slice(0, want.at).match(/\S*$/)[0].length;
  const after = want.block.slice(want.at).match(/^\S*/)[0].length;
  return at === want.at - before || at === want.at + after;
};

export class Driver {
  constructor(o) {
    Object.assign(this, o);
    this.problems = [];
  }
  check(label, ok, detail = "") {
    if (!ok) this.problems.push(detail ? `${label}: ${detail}` : label);
  }
  async start(s) {
    await this.context.addInitScript(`window.__iosOptions = ${JSON.stringify(this.ios ?? {})};\n${this.model}`);
    this.page = await this.context.newPage();
    if (s.slowEditor) {
      // Every request: the page is loaded twice (to seed it, then the one tested).
      await this.page.route(/MarkdownEditor[^/]*\.js/, async (route) => {
        await new Promise((r) => setTimeout(r, s.slowEditor));
        await route.continue().catch(() => {}); // the page left meanwhile
      });
    }
    await this.page.goto(`${this.base}/`);
    await this.page.waitForFunction(() => window.kubus?.repo, null, { timeout: 30000 });
    this.ids = await this.page.evaluate(this.seedInPage, spec);
  }
  async open(path) {
    await this.page.evaluate(() => { for (const k of Object.keys(localStorage)) if (k.startsWith("kubus.workspace.")) localStorage.removeItem(k); });
    await this.page.goto(`${this.base}/?n=${Math.random()}#${path}`);
    await this.page.waitForFunction(() => window.kubus?.repo && document.querySelector(".ws-pane"), null, { timeout: 30000 });
  }
  item(key) {
    return this.open(`/collections/${this.ids.collections.books}/items/${this.ids.items[`books/${key}`]}`);
  }
  view(name) {
    return this.open(`/collections/${this.ids.collections.books}/items?view=${this.ids.views[`books/${name}`]}`);
  }
  /** The editor's code loaded (the app does so in the background), as in ordinary use. */
  async warm() {
    await this.page.waitForFunction(() => performance.getEntriesByType("resource").some((r) => /MarkdownEditor[^/]*\.js/.test(r.name) && r.responseEnd), null, { timeout: 15000 });
    await this.page.waitForTimeout(150);
  }
  /** Scrolls the page so `text` is at `at` of the pane's height, as a finger would have left it. */
  async bring(text, at) {
    await this.page.locator(".ws-pane--active").getByText(text).first().waitFor();
    await this.page.evaluate(({ text, at }) => {
      const pane = document.querySelector(".ws-pane--active .ws-pane__body");
      const el = [...pane.querySelectorAll("p, li, h2, .view-field")].filter((e) => e.textContent.includes(text)).pop();
      window.__ios.scrollBy(el.getBoundingClientRect().top - (pane.getBoundingClientRect().top + pane.clientHeight * at));
    }, { text, at });
    await this.page.waitForTimeout(80);
  }
  /** A tap as a finger makes it: down, a moment, up. */
  async tap(x, y) {
    if (this.engine !== "chromium") return this.page.touchscreen.tap(x, y);
    this.cdp ??= await this.context.newCDPSession(this.page);
    await this.cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
    await this.page.waitForTimeout(70);
    await this.cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  }
  /** Where in the shown text a few letters into `text` are. */
  async pointIn(text, into = 6) {
    await this.page.locator(".ws-pane--active").getByText(text.trim()).first().waitFor();
    return this.page.evaluate(({ text, into }) => {
      const root = document.querySelector(".ws-pane--active .ws-pane__body");
      const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      for (let n; (n = walk.nextNode()); ) {
        const i = n.data.indexOf(text);
        if (i < 0 || !n.parentElement.getClientRects().length) continue;
        const r = document.createRange();
        r.setStart(n, i + into);
        r.setEnd(n, i + into + 1);
        const b = r.getBoundingClientRect();
        return { x: b.left + 1, y: b.top + b.height / 2 };
      }
      throw new Error(`no text "${text}" on the page`);
    }, { text, into });
  }
  /** Scrolled into what the keyboard leaves free, if it isn't there: a finger can only tap what is seen. */
  async reachable(point) {
    const p = await point();
    const { free } = await this.seen();
    if (p.y > free.top + 8 && p.y < free.bottom - 8) return p;
    await this.page.evaluate((by) => window.__ios.scrollBy(by), p.y - (free.top + free.bottom) / 2);
    await this.wait(100);
    return point();
  }
  async tapText(text, into) {
    const p = await this.reachable(() => this.pointIn(text, into));
    const want = await this.page.evaluate(({ x, y }) => window.__ios.textAt(x, y), p);
    await this.page.evaluate(() => window.__ios.reset());
    await this.tap(p.x, p.y);
    return want;
  }
  async tapOn(locator, dx = 0.4) {
    const p = await this.reachable(async () => { const b = await locator.boundingBox(); return { x: b.x + b.width * dx, y: b.y + b.height / 2 }; });
    await this.page.evaluate(() => window.__ios.reset());
    await this.tap(p.x, p.y);
  }
  seen() {
    return this.page.evaluate(() => window.__ios.seen());
  }
  model$() {
    return this.page.evaluate(() => { const { ups, downs, noKeyboard, hoverTaps, writes, windowScrolls, keyboard } = window.__ios; return { ups, downs, noKeyboard, hoverTaps: [...hoverTaps], writes: [...writes], windowScrolls, keyboard }; });
  }
  wait(ms) {
    return this.page.waitForTimeout(ms);
  }
  /** One tap was enough: editing, the keyboard up and never lost, the caret at `want`, in sight, everything at rest. */
  async editing(label, want, { fresh = true, within = 6000 } = {}) {
    await this.page.waitForFunction(() => { const s = window.__ios.seen(); return s.editing && s.cover > 0; }, null, { timeout: within }).catch(() => {});
    await this.wait(700);
    const s = await this.seen();
    const m = await this.model$();
    if (m.hoverTaps.length) this.check(`${label}: iOS takes the tap for a hover`, false, `shown between touch and click: ${m.hoverTaps.join("; ")}`);
    this.check(`${label}: the tap starts editing`, s.editing, `focus on ${s.focus}`);
    this.check(`${label}: the keyboard is up`, s.keyboard, m.noKeyboard ? "the editor took focus after the tap, without the keyboard" : "");
    this.check(`${label}: the keyboard never goes`, m.downs === 0, `went ${m.downs}×`);
    if (fresh) this.check(`${label}: the keyboard comes up once`, m.ups <= 1, `${m.ups}×`);
    if (!s.editing) return s;
    if (want) {
      const got = await this.page.evaluate(() => window.__ios.caretText());
      this.check(`${label}: the caret is where the tap was`, !!got && got.block === want.block && (Math.abs(got.at - want.at) <= 1 || (!fresh && wordEdge(want, got.at))), `tapped "${want.block}" at ${want.at}, caret in "${got?.block}" at ${got?.at}`);
    }
    this.sight(label, s);
    this.check(`${label}: the stand-in for the keyboard is gone`, s.held === 0);
    this.check(`${label}: nothing scrolls the window`, m.windowScrolls === 0);
    await this.still(label);
    return s;
  }
  sight(label, s) {
    const f = (o) => (o ? `${Math.round(o.top)}–${Math.round(o.bottom)}` : "none");
    this.check(`${label}: the caret is in sight`, s.caretSeen, `caret ${f(s.caret)}, free ${f(s.free)}, scroll ${Math.round(s.scroll)} of ${Math.round(s.max)}`);
    this.check(`${label}: the format bar sits on the keyboard`, s.bar != null && Math.abs(s.bar - s.viewBottom) <= 1, `bar's bottom ${s.bar}, keyboard's top ${s.viewBottom}`);
  }
  /** Nothing scrolls by itself. */
  async still(label, ms = 400) {
    const a = await this.seen();
    await this.wait(ms);
    const b = await this.seen();
    this.check(`${label}: the page is at rest`, Math.abs(a.scroll - b.scroll) < 1, `moved by ${Math.round(b.scroll - a.scroll)}`);
  }
  async drag(label, dy, o) {
    const r = await this.page.evaluate(({ dy, o }) => { window.__ios.writes.length = 0; return window.__ios.drag(dy, o); }, { dy, o });
    this.check(`${label}: the scroll goes where the finger sends it`, r.off < 2, `${Math.round(r.off)}px off`);
    await this.wait(1300);
    const s = await this.seen();
    this.check(`${label}: the page stays where it was scrolled to`, Math.abs(s.scroll - r.want) < 2, `${Math.round(s.scroll - r.want)}px away 1.3 s later`);
    const writes = (await this.model$()).writes;
    this.check(`${label}: no script scrolls`, writes.length === 0, `${writes.length} writes to scrollTop (each stops iOS's momentum)`);
    this.check(`${label}: still editing, the keyboard up`, s.editing && s.keyboard);
    return s;
  }
  /** The stored text of an item's field. */
  stored(item, field) {
    return this.page.evaluate(async ({ c, i, f }) => (await window.kubus.repo.getItem((await window.kubus.repo.listCollections()).find((x) => x.id === c), i))?.values?.[f] ?? null, { c: this.ids.collections.books, i: this.ids.items[`books/${item}`], f: this.ids.fields[`books.${field}`] });
  }
  field(name) {
    return this.page.locator(".ws-pane--active").getByRole("button", { name: `Edit ${name}`, exact: true }).first();
  }
}

export const scenarios = [];
const add = (name, run, more = {}) => scenarios.push({ name, run, ...more });

// ---- one tap -------------------------------------------------------------------------------------
for (const [where, text, at] of [["top", "Paragraph 0 ", 0.1], ["middle", "Paragraph 20 ", 0.4], ["lower half (under the keyboard)", "Paragraph 20 ", 0.8], ["end of the page", "Paragraph 44 ", 0.7]])
  add(`tap: long field, ${where}`, async (d) => {
    await d.item("long");
    await d.warm();
    await d.bring(text, at);
    const want = await d.tapText(text);
    await d.editing("tap", want);
  });
add("tap: short field", async (d) => {
  await d.item("short");
  await d.warm();
  await d.editing("tap", await d.tapText("Its last line", 5));
});
add("tap: empty field", async (d) => {
  await d.item("empty");
  await d.warm();
  await d.tapOn(d.field("Notes"));
  await d.editing("tap");
  await d.page.keyboard.type("Hello");
  await d.tapOn(d.page.locator(".ws-pane--active").getByText("Count", { exact: true }).first());
  await d.wait(700);
  d.check("what was typed is saved", (await d.stored("empty", "notes"))?.trim() === "Hello", JSON.stringify(await d.stored("empty", "notes")));
});
add("tap: AI field with Markdown", async (d) => {
  await d.item("short");
  await d.warm();
  await d.field("Summary").waitFor();
  await d.tapOn(d.field("Summary"), 0.2);
  await d.editing("tap");
});
add("tap: a table's cell, then the next one, one tap each", async (d) => {
  await d.view("All");
  await d.warm();
  const cells = d.page.locator(".ws-pane--active").getByRole("button", { name: "Edit Count", exact: true });
  await cells.first().waitFor();
  for (const [n, which] of [["first", 0], ["next", 1]]) {
    await d.tapOn(cells.nth(which)); // the edited cell is no button: the second tap is on the third row
    await d.wait(900);
    const [s, m] = [await d.seen(), await d.model$()];
    d.check(`${n}: the tap isn't taken for a hover`, !m.hoverTaps.length, m.hoverTaps.join());
    d.check(`${n}: edited, the keyboard up`, s.field && s.keyboard, `focus on ${s.focus}`);
  }
});
add("tap: Markdown block of a view", async (d) => {
  await d.view("Text");
  await d.warm();
  await d.bring("Paragraph 12 ", 0.7);
  await d.editing("tap", await d.tapText("Paragraph 12 "));
});
add("tap: Markdown block of a dashboard", async (d) => {
  await d.open(`/dashboards/${d.ids.dashboards.d}`);
  await d.warm();
  await d.page.locator(".ws-pane--active").getByText("Its last line").waitFor();
  await d.editing("tap", await d.tapText("Its last line", 5));
});
add("tap: new item's form", async (d) => {
  await d.open(`/collections/${d.ids.collections.books}/items/new`);
  await d.warm();
  const area = d.page.locator(".ws-pane--active .md-editor__content[contenteditable=true]").first();
  await area.waitFor();
  await d.wait(500); // the form's other editors made too
  await d.tapOn(area);
  await d.editing("tap");
  await d.page.keyboard.type("Hello");
  d.check("typed into it", (await area.textContent()).includes("Hello"));
});
for (const [name, ms] of [["not loaded yet", 0], ["loading for 4 s", 4000]])
  add(`tap: right after the start, the editor ${name}`, async (d) => {
    await d.item("long");
    await d.page.locator(".ws-pane--active").getByText("Paragraph 1 ").first().waitFor();
    await d.editing("tap", await d.tapText("Paragraph 1 "), { within: 12000 });
  }, { slowEditor: ms });
add("tap: right after the start, far down, the editor loading for 2 s", async (d) => {
  await d.item("long");
  await d.bring("Paragraph 30 ", 0.6);
  await d.editing("tap", await d.tapText("Paragraph 30 "), { within: 12000 });
}, { slowEditor: 2000 });
for (const [name, ios] of [["the keyboard slow", { kbDelay: 700 }], ["the viewport's events late", { kbDelay: 250, eventDelay: 600 }], ["the keyboard in steps", { steps: 8 }], ["a small keyboard", { kb: 260 }]])
  add(`tap: ${name}`, async (d) => {
    await d.item("long");
    await d.warm();
    await d.bring("Paragraph 44 ", 0.75);
    const want = await d.tapText("Paragraph 44 ");
    await d.wait(1500);
    await d.editing("tap", want);
  }, { ios });

add("tap: a second, impatient tap while the editor loads", async (d) => {
  await d.item("long");
  const want = await d.tapText("Paragraph 1 ");
  await d.wait(500);
  const p = await d.pointIn("Paragraph 1 ", 12);
  await d.tap(p.x, p.y);
  await d.editing("tap", want, { within: 12000 });
}, { slowEditor: 5000 });
add("typing: what is typed while the editor loads isn't lost", async (d) => {
  await d.item("short");
  await d.tapText("Its last line", 4);
  await d.wait(400);
  await d.page.keyboard.type("very ");
  await d.editing("tap", null, { within: 12000 });
  const text = await d.page.locator(".md-editor__content").first().innerText();
  d.check("it is where the tap was", text.includes("Its very last line"), text.slice(-40));
}, { slowEditor: 5000 });

// ---- from one field to the next ------------------------------------------------------------------
add("switch: from one Markdown field to another in one tap", async (d) => {
  await d.item("short");
  await d.warm();
  await d.tapText("Its last line", 5);
  await d.editing("first");
  await d.page.keyboard.type("XYZ");
  const want = await d.tapText("Second field", 7);
  await d.wait(500);
  await d.editing("second", want, { fresh: false });
  d.check("the first is saved", (await d.stored("short", "notes"))?.includes("XYZ"), JSON.stringify(await d.stored("short", "notes")));
});
add("switch: from a text field to a Markdown field in one tap", async (d) => {
  await d.item("short");
  await d.warm();
  await d.tapOn(d.field("Count"));
  await d.wait(600);
  const want = await d.tapText("Second field", 7);
  await d.wait(500);
  await d.editing("Markdown", want, { fresh: false });
});
add("switch: from a Markdown field to a number in one tap", async (d) => {
  await d.item("short");
  await d.warm();
  await d.tapText("Second field", 7);
  await d.editing("Markdown");
  await d.tapOn(d.field("Count"));
  await d.wait(900);
  const s = await d.seen();
  const m = await d.model$();
  d.check("the tap isn't taken for a hover", !m.hoverTaps.length, m.hoverTaps.join());
  d.check("the number is edited, the keyboard up", s.field && !s.editing && s.keyboard, `focus on ${s.focus}`);
});
add("tap elsewhere: saved, the keyboard gone, then one tap edits again", async (d) => {
  await d.item("short");
  await d.warm();
  await d.tapText("Its last line", 5);
  await d.editing("first");
  await d.page.keyboard.type("XYZ");
  await d.tapOn(d.page.locator(".ws-pane--active .cds--label", { hasText: "Count" }).first());
  await d.wait(1200);
  const s = await d.seen();
  d.check("no longer editing", !s.editing && !s.field && !s.keyboard, `focus on ${s.focus}, keyboard ${s.keyboard}`);
  d.check("saved", (await d.stored("short", "notes"))?.includes("XYZ"));
  await d.editing("again", await d.tapText("Second field", 7));
});
add("Done on the keyboard, then one tap in the text brings it back", async (d) => {
  await d.item("long");
  await d.warm();
  await d.bring("Paragraph 20 ", 0.3);
  await d.tapText("Paragraph 20 ");
  await d.editing("first");
  await d.page.evaluate(() => window.__ios.done());
  await d.wait(900);
  d.check("the bar goes with the keyboard", (await d.seen()).bar == null);
  await d.page.evaluate(() => window.__ios.reset());
  const p = await d.reachable(() => d.pointIn("Paragraph 20 ", 12));
  await d.tap(p.x, p.y);
  await d.editing("again");
});
add("tap elsewhere in the text being edited moves the caret", async (d) => {
  await d.item("long");
  await d.warm();
  await d.bring("Paragraph 20 ", 0.1);
  await d.tapText("Paragraph 20 ");
  await d.editing("first");
  const before = await d.seen();
  const want = await d.tapText("Paragraph 21 ", 9);
  const s = await d.editing("second", want, { fresh: false });
  d.check("the page doesn't move for it", Math.abs(s.scroll - before.scroll) < 2, `by ${Math.round(s.scroll - before.scroll)}`);
});
add("tap on a link in the text opens no editor", async (d) => {
  await d.item("short");
  await d.warm();
  await d.page.locator(".ws-pane--active .md-view a").first().waitFor();
  await d.page.evaluate(() => document.addEventListener("click", (e) => e.target.closest("a") && e.preventDefault(), true));
  await d.tapOn(d.page.locator(".ws-pane--active .md-view a").first());
  await d.wait(600);
  const s = await d.seen();
  d.check("not editing, no keyboard", !s.editing && !s.keyboard && s.held === 0);
});

// ---- the text stays where it was tapped ------------------------------------------------------------
add("tap: text in the free part doesn't move", async (d) => {
  await d.item("long");
  await d.warm();
  await d.bring("Paragraph 20 ", 0.2);
  const a = await d.pointIn("Paragraph 20 ");
  await d.tapText("Paragraph 20 ");
  await d.editing("tap");
  const b = await d.pointIn("Paragraph 20 ");
  d.check("the tapped line stays put", Math.abs(a.y - b.y) <= 2, `moved by ${Math.round(b.y - a.y)}px`);
});

add("tap: a list's item, a heading", async (d) => {
  await d.item("long");
  await d.warm();
  await d.bring("item 7 two", 0.3);
  await d.editing("item", await d.tapText("item 7 two", 6));
  await d.editing("heading", await d.tapText("Heading 13", 4), { fresh: false });
});
add("format bar: its buttons and menu keep the keyboard and the caret", async (d) => {
  await d.item("long");
  await d.warm();
  await d.bring("Paragraph 20 ", 0.7);
  await d.tapText("Paragraph 20 ");
  await d.editing("tap");
  const press = async (name) => { const b = await d.page.locator(".md-bar--keyboard").getByRole("button", { name }).first().boundingBox(); await d.page.evaluate(() => window.__ios.reset()); await d.tap(b.x + b.width / 2, b.y + b.height / 2); await d.wait(600); };
  const kept = async (what) => { const [s, m] = [await d.seen(), await d.model$()]; d.check(`${what}: still editing, the keyboard never gone`, s.editing && s.keyboard && !m.downs && !m.hoverTaps.length, `focus on ${s.focus}, went ${m.downs}×, hovers ${m.hoverTaps.join()}`); d.sight(what, s); };
  await press("Bold");
  await kept("Bold");
  await d.page.keyboard.type("fat");
  d.check("Bold is on", (await d.page.locator(".md-editor__content strong", { hasText: "fat" }).count()) > 0);
  await press("Insert");
  await kept("Insert");
});

// ---- typing --------------------------------------------------------------------------------------
add("typing: at the end of a long text the caret stays in sight, line after line", async (d) => {
  await d.item("long");
  await d.warm();
  await d.bring("Paragraph 44 ", 0.5);
  await d.tapText("Paragraph 44 ");
  await d.editing("tap");
  for (let i = 0; i < 12; i++) {
    await d.page.keyboard.press("Enter");
    await d.page.keyboard.type(`new line ${i}`);
    await d.wait(120);
    const s = await d.seen();
    if (!s.caretSeen) return d.sight(`line ${i}`, s);
  }
  await d.still("after typing");
});
add("typing: after scrolling away, the caret comes back in sight", async (d) => {
  await d.item("long");
  await d.warm();
  await d.bring("Paragraph 20 ", 0.2);
  await d.tapText("Paragraph 20 ");
  await d.editing("tap");
  await d.drag("scroll away", 1500);
  await d.page.keyboard.type("Z");
  await d.wait(500);
  d.sight("typed", await d.seen());
});
add("typing: with other fields below, the last line of a short field", async (d) => {
  await d.item("empty");
  await d.warm();
  await d.tapOn(d.field("Notes"));
  await d.editing("tap");
  for (let i = 0; i < 25; i++) await d.page.keyboard.press("Enter");
  await d.page.keyboard.type("end");
  await d.wait(400);
  d.sight("typed", await d.seen());
});

// ---- scrolling while editing -----------------------------------------------------------------------
const SCROLLS = [
  ["a slow drag", 500, { frames: 40 }],
  ["a flick with momentum", 250, { glide: 900 }],
  ["a flick up with momentum", -250, { glide: -900 }],
  ["momentum that pans the viewport", 250, { glide: 900, pan: true }],
  ["a drag up that pans the viewport", -300, { glide: -500, pan: true }],
];
for (const [name, dy, o] of SCROLLS)
  add(`scroll: ${name}`, async (d) => {
    await d.item("long");
    await d.warm();
    await d.bring("Paragraph 20 ", 0.2);
    await d.tapText("Paragraph 20 ");
    await d.editing("tap");
    await d.wait(700);
    await d.drag(name, dy, o);
  });
add("scroll: right after the tap, while the keyboard comes up", async (d) => {
  await d.item("long");
  await d.warm();
  await d.bring("Paragraph 20 ", 0.2);
  await d.tapText("Paragraph 20 ");
  await d.page.waitForFunction(() => window.__ios.seen().editing);
  await d.drag("scroll", 250, { glide: 900 });
}, { ios: { kbDelay: 350 } });
add("scroll: begun outside the edited field, it stays open", async (d) => {
  await d.item("short");
  await d.warm();
  await d.tapText("Its last line", 5);
  await d.editing("tap");
  await d.page.evaluate(() => {
    const el = [...document.querySelectorAll(".ws-pane--active .view-field")].pop();
    for (const type of ["pointerdown", "pointercancel"]) el.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerType: "touch" }));
  });
  await d.wait(900);
  const s = await d.seen();
  d.check("still editing, the keyboard up", s.editing && s.keyboard);
});
add("scroll: near the end while iOS pans, the page keeps its length", async (d) => {
  await d.item("long");
  await d.warm();
  await d.bring("Paragraph 44 ", 0.3);
  await d.tapText("Paragraph 44 ");
  await d.editing("tap");
  const a = await d.seen();
  await d.page.evaluate(() => window.__ios.setPan(120));
  await d.wait(300);
  const b = await d.seen();
  d.check("its length", Math.abs(a.max - b.max) < 1, `${Math.round(a.max)} → ${Math.round(b.max)}`);
  d.check("its place", Math.abs(a.scroll - b.scroll) < 1, `${Math.round(a.scroll)} → ${Math.round(b.scroll)}`);
});
add("scroll: right after typing", async (d) => {
  await d.item("long");
  await d.warm();
  await d.bring("Paragraph 20 ", 0.2);
  await d.tapText("Paragraph 20 ");
  await d.editing("tap");
  await d.page.keyboard.type("Z");
  await d.drag("scroll", 250, { glide: 900, pan: true });
});
add("scroll: late viewport events don't pull it back", async (d) => {
  await d.item("long");
  await d.warm();
  await d.bring("Paragraph 20 ", 0.2);
  await d.tapText("Paragraph 20 ");
  await d.editing("tap");
  const r = await d.page.evaluate(async () => { const r = await window.__ios.drag(300, { glide: 700 }); window.__ios.setPan(40); await new Promise((r) => setTimeout(r, 200)); window.__ios.setPan(0); return r; });
  await d.wait(1300);
  const s = await d.seen();
  d.check("the page stays where it was scrolled to", Math.abs(s.scroll - r.want) < 2, `${Math.round(s.scroll - r.want)}px away`);
});
add("scroll: to the end of the page, its last field clear of the keyboard", async (d) => {
  await d.item("long");
  await d.warm();
  await d.bring("Paragraph 41 ", 0.2);
  await d.tapText("Paragraph 41 ");
  await d.editing("tap");
  await d.drag("scroll", 3000, { glide: 3000 });
  const { bottom, free } = await d.page.evaluate(() => { const f = [...document.querySelectorAll(".ws-pane--active .view-field")].pop(); return { bottom: f.getBoundingClientRect().bottom, free: window.__ios.seen().free }; });
  d.check("the last field is above the bar", bottom <= free.bottom + 1, `its bottom ${Math.round(bottom)}, the bar's top ${Math.round(free.bottom)}`);
});
add("scroll: nothing is left over once the keyboard is gone", async (d) => {
  await d.item("long");
  await d.warm();
  const h = () => d.page.evaluate(() => document.querySelector(".ws-pane--active .ws-pane__body").scrollHeight);
  await d.bring("Paragraph 20 ", 0.2);
  const before = await h();
  await d.tapText("Paragraph 20 ");
  const at = (await d.editing("tap")).scroll;
  await d.page.keyboard.press("Escape");
  await d.wait(900);
  const s = await d.seen();
  d.check("the page stays where it is", Math.abs(s.scroll - at) < 2, `${Math.round(at)} → ${Math.round(s.scroll)}`);
  d.check("not editing, the keyboard gone, no bar", !s.editing && !s.keyboard && s.bar == null);
  d.check("the page is as long as before", Math.abs((await h()) - before) <= 2, `${before} → ${await h()}`);
});
