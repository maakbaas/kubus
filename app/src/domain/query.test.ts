import { describe, expect, it } from "vitest";
import type { FieldDef, Item, Collection } from "./model";
import { applyQuery, defaultQuery, filterCodeValue, filterPreset, filterValueProblem, naturalCompare, PAGE_ITEM, resolveFilterValues, timeSort, withEmptyGroups, type FilterRule, type QueryContext } from "./query";
import { blockQuery, parseBlock, withQuery } from "./views";

const field = (id: string, name: string, kind: FieldDef["kind"], position: number): FieldDef => ({
  id, collectionId: "t", name, kind, targetCollectionId: null, componentId: null, code: null, output: null, frameRatio: null, choiceFilter: [], toggleIcon: null, strikeThrough: false, position,
});

const collection: Collection = {
  id: "t", name: "Book", pluralName: "Books", icon: null, description: "", itemViews: [], spaceIds: null,
  fields: [field("title", "Title", "string", 0), field("pages", "Pages", "number", 1)],
  createdAt: "", updatedAt: "",
};

const book = (id: string, title: string, pages: number | null): Item => ({
  id, collectionId: "t", spaceId: "default", values: { title, pages }, createdAt: "", updatedAt: "",
});

const ctx: QueryContext = { refLabel: () => "" };
const books = [book("1", "Charlie", 300), book("2", "Alpha", null), book("3", "Bravo", 120)];
const ids = (r: ReturnType<typeof applyQuery>) => r.groups[0].items.map((o) => o.id);

describe("applyQuery", () => {
  it("sorts by title by default", () => {
    expect(ids(applyQuery(collection, books, defaultQuery(), ctx))).toEqual(["2", "3", "1"]);
  });

  it("keeps empty values last in both directions", () => {
    const asc = { ...defaultQuery(), sort: [{ fieldId: "pages", direction: "asc" as const }] };
    const desc = { ...asc, sort: [{ fieldId: "pages", direction: "desc" as const }] };
    expect(ids(applyQuery(collection, books, asc, ctx))).toEqual(["3", "1", "2"]);
    expect(ids(applyQuery(collection, books, desc, ctx))).toEqual(["1", "3", "2"]);
  });

  it("sorts by several levels: each next one orders what the ones above leave equal", () => {
    const tied = [book("1", "Charlie", 120), book("2", "Alpha", 300), book("3", "Bravo", 120), book("4", "Delta", null)];
    const q = (direction: "asc" | "desc") => ({
      ...defaultQuery(),
      sort: [{ fieldId: "pages", direction }, { fieldId: "title", direction: "asc" as const }],
    });
    expect(ids(applyQuery(collection, tied, q("asc"), ctx))).toEqual(["3", "1", "2", "4"]);
    expect(ids(applyQuery(collection, tied, q("desc"), ctx))).toEqual(["2", "3", "1", "4"]);
  });

  it("filters and searches", () => {
    const q = { ...defaultQuery(), filters: [{ id: "f", fieldId: "title", operator: "contains" as const, value: "a" }] };
    expect(applyQuery(collection, books, q, ctx).total).toBe(3);
    expect(applyQuery(collection, books, defaultQuery(), ctx, "brav").total).toBe(1);
  });

  it("filters a checkbox on true or false", () => {
    const withRead: Collection = { ...collection, fields: [...collection.fields, field("read", "Read", "checkbox", 2)] };
    const items = books.map((b, i) => ({ ...b, values: { ...b.values, read: i === 0 } }));
    const is = (value: string) => ids(applyQuery(withRead, items, { ...defaultQuery(), filters: [{ id: "f", fieldId: "read", operator: "is" as const, value }] }, ctx));
    expect(is("true")).toEqual(["1"]);
    expect(is(" False ")).toEqual(["2", "3"]);
  });
});

describe("the item itself", () => {
  it("filters an item page's block to the page's item, or every other one", () => {
    const rule = (operator: "is" | "isNot"): FilterRule => ({ id: "f", fieldId: "$id", operator, value: PAGE_ITEM });
    const page = { collection, item: books[2], refLabel: () => "" };
    const run = (operator: "is" | "isNot") => ids(applyQuery(collection, books, { ...defaultQuery(), filters: resolveFilterValues([rule(operator)], page) }, ctx));
    expect(run("is")).toEqual(["3"]);
    expect(run("isNot")).toEqual(["2", "1"]);
    // Not on an item page: nothing to be.
    expect(applyQuery(collection, books, { ...defaultQuery(), filters: resolveFilterValues([rule("is")], null) }, ctx).total).toBe(3);
    // A new item isn't given an id by it.
    expect(filterPreset(collection, [{ ...rule("is"), value: "3" }])).toEqual({});
  });

  it("matches nothing for a value the page's item doesn't have, not everything", () => {
    const withAuthor: Collection = { ...collection, fields: [...collection.fields, field("author", "Author", "string", 2), field("mentor", "Mentor", "string", 3)] };
    const page = { collection: withAuthor, item: { ...books[2], values: { ...books[2].values, mentor: null } }, refLabel: () => "" };
    const run = (operator: "is" | "isNot") => ids(applyQuery(withAuthor, books, { ...defaultQuery(), filters: resolveFilterValues([{ id: "f", fieldId: "title", operator, value: `${PAGE_ITEM}.mentor` }], page) }, ctx));
    expect(run("is")).toEqual([]);
    // "Is not" nothing holds for every item.
    expect(run("isNot")).toEqual(["2", "3", "1"]);
  });
});

describe("And and Or", () => {
  const r = (fieldId: string, operator: FilterRule["operator"], value: string, join?: "or"): FilterRule => ({ id: `${fieldId}${value}`, fieldId, operator, value, ...(join && { join }) });
  const run = (filters: FilterRule[], inherited: FilterRule[] = []) => ids(applyQuery(collection, books, { ...defaultQuery(), filters, inherited }, ctx));

  it("reads a filter's rules in order: And narrows, Or lets more in", () => {
    expect(run([r("title", "contains", "ar"), r("pages", "gt", "200")])).toEqual(["1"]);
    expect(run([r("title", "is", "Alpha"), r("pages", "gt", "200", "or")])).toEqual(["2", "1"]);
    // (Alpha or Bravo) and more than 100 pages: no precedence, in order.
    expect(run([r("title", "is", "Alpha"), r("title", "is", "Bravo", "or"), r("pages", "gt", "100")])).toEqual(["3"]);
  });

  it("builds a block's filter on the view's: its And rules tighten it, its Or rules make exceptions", () => {
    const view = [r("pages", "gt", "100")];
    expect(run([], view)).toEqual(["3", "1"]);
    expect(run([r("title", "is", "Bravo")], view)).toEqual(["3"]);
    expect(run([r("title", "is", "Alpha", "or")], view)).toEqual(["2", "3", "1"]);
    // The view's own Or is kept together: (more than 100 or Alpha) and not Charlie.
    expect(run([r("title", "isNot", "Charlie")], [...view, r("title", "is", "Alpha", "or")])).toEqual(["2", "3"]);
  });

  it("frames each filter with its date period", () => {
    const dated: Collection = { ...collection, fields: [...collection.fields, field("read", "Read", "date", 2)] };
    const items = [book("1", "Charlie", 300), book("2", "Alpha", null), book("3", "Bravo", 120)].map((b, i) => ({ ...b, values: { ...b.values, read: `2026-0${i + 1}-15` } }));
    const january = r("read", "between", "2026-01-01..2026-01-31");
    const q = (filters: FilterRule[], inherited: FilterRule[] = []) => ids(applyQuery(dated, items, { ...defaultQuery(), filters, inherited }, ctx));
    // Or within the filter stays inside its period: January and (Alpha or Charlie).
    expect(q([january, r("title", "is", "Alpha"), r("title", "is", "Charlie", "or")])).toEqual(["1"]);
    // A block's Or is an exception to the view's period.
    expect(q([r("title", "is", "Alpha", "or")], [january])).toEqual(["2", "1"]);
  });

  it("leaves a rule without its value out, so a new Or rule doesn't let everything through", () => {
    expect(run([r("pages", "gt", "200"), r("title", "contains", "", "or")])).toEqual(["1"]);
  });

  it("presets a new item only with what every listed item meets", () => {
    const linked: Collection = { ...collection, fields: [...collection.fields, { ...field("author", "Author", "item", 2), targetCollectionId: "a" }] };
    expect(filterPreset(linked, [r("author", "is", "x")], [r("pages", "gt", "1")])).toEqual({ author: "x" });
    expect(filterPreset(linked, [r("author", "is", "x", "or")], [r("pages", "gt", "1")])).toEqual({});
  });
});

describe("{{ }} code in filter values", () => {
  const done = field("done", "Done", "checkbox", 0);
  const pages = field("pages", "Pages", "number", 1);
  const tasks: Collection = { id: "t", name: "Task", pluralName: "Tasks", icon: null, description: "", fields: [done, pages], itemViews: [], spaceIds: null, createdAt: "", updatedAt: "" };
  const task = (id: string, d: boolean, p: number): Item => ({ id, collectionId: "t", spaceId: "default", values: { done: d, pages: p }, createdAt: "", updatedAt: "" });
  const items = [task("a", true, 10), task("b", false, 300)];
  const ids = (filters: FilterRule[], page: Parameters<typeof resolveFilterValues>[1] = null) =>
    applyQuery(tasks, items, { ...defaultQuery(), filters: resolveFilterValues(filters, page) }, { refLabel: () => "" }).groups.flatMap((g) => g.items.map((i) => i.id));

  it("is worked out as if its result had been typed", () => {
    expect(ids([{ id: "r", fieldId: "done", operator: "is", value: "{{ 1 == 1 }}" }])).toEqual(["a"]);
    expect(ids([{ id: "r", fieldId: "done", operator: "is", value: "{{ 1 == 2 }}" }])).toEqual(["b"]);
    expect(ids([{ id: "r", fieldId: "pages", operator: "gt", value: "{{ 10 * 10 }}" }])).toEqual(["b"]);
  });

  it("matches nothing when it can't be compared, never the wrong items", () => {
    expect(ids([{ id: "r", fieldId: "done", operator: "is", value: "maybe" }])).toEqual([]);
    expect(ids([{ id: "r", fieldId: "done", operator: "is", value: "{{ nope() }}" }])).toEqual([]);
    expect(ids([{ id: "r", fieldId: "done", operator: "is", value: "{{ $items.length }}" }])).toEqual([]);
    expect(filterCodeValue("{{ $item.Pages }}", null)).toMatch(/^⚠ \$item is the page's item/);
    expect(filterValueProblem(done, "is", "maybe")).toMatch(/true or false/);
  });

  it("reads the page's item as $item on an item page", () => {
    const page = { collection: tasks, item: task("p", false, 50), refLabel: () => "" };
    expect(ids([{ id: "r", fieldId: "pages", operator: "gt", value: "{{ $item.Pages }}" }], page)).toEqual(["b"]);
  });
});

describe("date periods", () => {
  const dated: Collection = { ...collection, fields: [...collection.fields, field("read", "Read", "date", 2), field("at", "At", "datetime", 3)] };
  const at = (id: string, read: string | null, at: string | null): Item => ({ ...book(id, id, null), values: { title: id, read, at } });
  const items = [at("a", "2026-09-30", null), at("b", "2026-10-01", "2026-10-15T10:00:00"), at("c", "2026-10-31", null), at("d", null, null)];
  const between = (fieldId: string, value: string) => ({ ...defaultQuery(), filters: [{ id: "r", fieldId, operator: "between" as const, value }] });

  it("matches the days of a period, both included; empty never", () => {
    expect(ids(applyQuery(dated, items, between("read", "2026-10-01..2026-10-31"), ctx))).toEqual(["b", "c"]);
    expect(ids(applyQuery(dated, items, between("at", "2026-10-15..2026-10-15"), ctx))).toEqual(["b"]);
  });

  it("matches a date & time by its minute in a period of minutes, a date by its day", () => {
    expect(ids(applyQuery(dated, items, between("at", "2026-10-15T10:00..2026-10-15T10:59"), ctx))).toEqual(["b"]);
    expect(ids(applyQuery(dated, items, between("at", "2026-10-15T09:00..2026-10-15T09:59"), ctx))).toEqual([]);
    expect(ids(applyQuery(dated, items, between("read", "2026-10-01T08:00..2026-10-01T08:59"), ctx))).toEqual(["b"]);
    expect(filterValueProblem(dated.fields[3], "between", "hour-23..hour+0")).toBeUndefined();
  });

  it("matches nothing for a value that isn't a period", () => {
    expect(ids(applyQuery(dated, items, between("read", "2026-10-31..2026-10-01"), ctx))).toEqual([]);
    expect(filterValueProblem(dated.fields[2], "between", "October")).toBeTruthy();
    expect(filterValueProblem(dated.fields[2], "between", "2026-10-01..2026-10-31")).toBeUndefined();
  });
});

describe("naturalCompare", () => {
  it("orders as localeCompare with numeric does", () => {
    const texts = ["item 10", "Item 2", "item 1", "éclair", "eclair", "Zebra", "apple", "a10b", "a9b", "", " ", "002", "2", "10", "-1", "1.5", "1.10", "ß", "ss", "Ä", "z"];
    const byLocale = [...texts].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
    expect([...texts].sort(naturalCompare)).toEqual(byLocale);
    for (const a of texts) for (const b of texts) expect(Math.sign(naturalCompare(a, b))).toBe(Math.sign(a.localeCompare(b, undefined, { numeric: true })));
  });
});

describe("timeSort", () => {
  it("is ascending by the first date or date & time field", () => {
    const dated = { ...collection, fields: [...collection.fields, field("at", "At", "datetime", 2), field("day", "Day", "date", 3)] };
    expect(timeSort(dated)).toEqual([{ fieldId: "at", direction: "asc" }]);
  });

  it("is null without one", () => {
    expect(timeSort(collection)).toBeNull();
  });
});

describe("withEmptyGroups", () => {
  const withDone: Collection = { ...collection, fields: [...collection.fields, field("done", "Done", "checkbox", 2)] };
  const todo = (id: string, title: string, done: boolean): Item => ({ ...book(id, title, null), values: { title, done } });
  const keys = (r: ReturnType<typeof applyQuery>) => r.groups.map((g) => `${g.key}:${g.items.length}`);

  it("keeps a checkbox's group without items, and groups of items filtered out, in the groups' order", () => {
    const all = [todo("1", "A", true), todo("2", "B", true)];
    const byDone = { ...defaultQuery(), groupBy: "done" };
    expect(keys(withEmptyGroups(withDone, applyQuery(withDone, all, byDone, ctx), all, byDone, ctx))).toEqual(["yes:2", "no:0"]);
    const byPages = { ...defaultQuery(), groupBy: "pages", filters: [{ id: "f", fieldId: "pages", operator: "gt" as const, value: "200" }] };
    // Bravo (120) is filtered out but keeps its group; Alpha has no value: no "(empty)" group made up.
    expect(keys(withEmptyGroups(collection, applyQuery(collection, books, byPages, ctx), books, byPages, ctx))).toEqual(["120:0", "300:1"]);
  });

  it("leaves a result not grouped as it is", () => {
    const r = applyQuery(collection, books, defaultQuery(), ctx);
    expect(withEmptyGroups(collection, r, books, defaultQuery(), ctx)).toBe(r);
  });
});

describe("a custom group order", () => {
  it("lists the groups as chosen, new ones after them A to Z, the empty group last; and is stored with the block", () => {
    const withShelf: Collection = { ...collection, fields: [...collection.fields, field("shelf", "Shelf", "string", 2)] };
    const on = (id: string, shelf: string) => ({ ...book(id, id, null), values: { title: id, shelf } });
    const items = [on("1", "b"), on("2", "a"), on("3", "c"), on("4", "d"), on("5", "")];
    const q = { ...defaultQuery(), groupBy: "shelf", groupOrder: "custom" as const, groupCustom: ["c", "a"] };
    expect(applyQuery(withShelf, items, q, ctx).groups.map((g) => g.key)).toEqual(["c", "a", "b", "d", ""]);
    const block = withQuery(parseBlock({ id: "b", kind: "table" })!, q);
    const back = parseBlock(JSON.parse(JSON.stringify(block)))!;
    expect(blockQuery(null, back)).toMatchObject({ groupOrder: "custom", groupCustom: ["c", "a"] });
  });
});

describe("group by ignores the whitespace around a text", () => {
  const tagged: Collection = { ...collection, fields: [...collection.fields, field("tags", "Tags", "string_list", 2)] };
  const items = [book("1", "Dune", 1), book("2", " Dune ", 2), book("3", "  ", 3)];
  items[0]!.values.tags = ["a", "a ", " "];
  items[1]!.values.tags = [" a"];

  it("makes one group of them, a blank one empty, an item in it once", () => {
    const by = (groupBy: string) => applyQuery(tagged, items, { ...defaultQuery(), groupBy }, ctx).groups.map((g) => `${g.key}:${g.items.length}`);
    expect(by("title")).toEqual(["Dune:2", ":1"]);
    expect(by("tags")).toEqual(["a:2", ":1"]);
  });

  it("\"is\" finds all of a group", () => {
    const filters: FilterRule[] = [{ id: "f", fieldId: "title", operator: "is", value: "Dune" }];
    expect(applyQuery(tagged, items, { ...defaultQuery(), filters }, ctx).total).toBe(2);
  });
});
