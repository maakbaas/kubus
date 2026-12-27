// Filtering, sorting and grouping of items: the "query" part of a view. Storage-free and
// UI-free. Everything kind-specific lives in KIND_RULES, so a new field kind (or operator)
// is added in one place.

import { dollarNames, ERROR_PREFIX, fieldLookup, render, splitWarnings, type RefLabel } from "./components";
import { checklistItems } from "./checklist";
import { formatMinute, FROM_NOW, inMinutes, momentOfValue, resolveAnchored, resolveRange, splitAnchor } from "./datePeriod";
import { formatDate, htmlPlainText } from "./fieldKinds";
import { dateGroup, dateGroupValue, type GroupDate } from "./groupDate";
import { filterTree, holds, requiredRules } from "./filterTree";
import { markdownPlainText } from "./markdownExcerpt";
import { numberList } from "./numberList";
import { fieldValue, itemLabel, pickableFields, selfField, stringList, valueKind, type FieldDef, type FieldValue, type Item, type Collection, type ValueKind } from "./model";

/** Pseudo fields that every item has, usable for sorting (and the default sort). */
export const TITLE = "$title";
export const UPDATED = "$updated";
export const CREATED = "$created";

export type FilterOperator =
  | "contains"
  | "notContains"
  | "is"
  | "isNot"
  | "gt"
  | "lt"
  | "before"
  | "after"
  | "between"
  | "isChecked"
  | "isNotChecked"
  | "isEmpty"
  | "isNotEmpty";

export interface FilterRule {
  id: string;
  fieldId: string;
  operator: FilterOperator;
  /** The comparison value as entered (text, number, yyyy-mm-dd, yyyy-mm-dd..yyyy-mm-dd or an item id). */
  value: string;
  /** How it joins the rules before it (and the filter it builds on): "or" lets more items in; absent = and, narrowing (domain/filterTree.ts). */
  join?: "or";
  /** Shown on the filter bar (a view's filter while its bar is shown): its value edited there, in a row of its own. */
  onBar?: true;
}

export interface SortRule {
  fieldId: string;
  direction: "asc" | "desc";
}

export interface ViewQuery {
  filters: FilterRule[];
  /** The filter these build on (a block's view's, or its item page's): applied first, `filters` after it. */
  inherited?: FilterRule[];
  sort: SortRule[];
  /** Field to group by, or null. */
  groupBy: string | null;
  /** Order of the groups: by their value (A to Z / Z to A), the largest first, or custom (`groupCustom`). Default "asc". */
  groupOrder?: GroupOrder;
  /** A custom order's group keys, in order (dragged in Sort and group); groups not in it follow, A to Z. */
  groupCustom?: string[];
  /** A date or date & time field's groups: by its year, month, week, day or hour (date & time only). Absent = day. */
  groupDate?: GroupDate;
}

export type GroupOrder = "asc" | "desc" | "count" | "custom";

/** Resolves things the query needs but doesn't own (e.g. labels of referenced items). */
export interface QueryContext {
  /** Label of a referenced item, by the reference field and the item id. */
  refLabel(field: FieldDef, itemId: string): string;
}

export interface ItemGroup {
  key: string;
  label: string;
  items: Item[];
}

export interface QueryResult {
  groups: ItemGroup[];
  /** Items after filtering (an item in several groups counts once). */
  total: number;
}

// --- Per-kind rules ---------------------------------------------------------------------

export interface OperatorSpec {
  id: FilterOperator;
  label: string;
  /** Whether the operator takes a comparison value. */
  needsValue: boolean;
}

interface KindRules {
  operators: OperatorSpec[];
  /** Plain text used for contains / is and as a fallback. */
  text(field: FieldDef, value: FieldValue, ctx: QueryContext): string;
  /** Comparable key for sorting; null sorts last. */
  sortKey(field: FieldDef, value: FieldValue, ctx: QueryContext): string | number | null;
  /** Group keys (an item may fall in several groups, e.g. lists); omit for "not groupable". */
  groupKeys?(field: FieldDef, value: FieldValue, ctx: QueryContext, by?: GroupDate): { key: string; label: string }[];
  /** The value a new item gets to land in the group with this (non-empty) key; omit when none does. */
  groupValue?(key: string): FieldValue;
  /** Every group a field of this kind can make, whether any item is in it or not (a checkbox: both); omit when open-ended. */
  allGroups?(field: FieldDef): { key: string; label: string }[];
  /**
   * The value a new item needs to pass this rule of a filter it is added under (`filterPreset`), given what earlier rules
   * set (`current`); undefined: none is needed or it can't be told. Omit for kinds no rule presets.
   */
  preset?(rule: FilterRule, current: FieldValue | undefined): FieldValue | undefined;
}

/** A reference rule's item ("Author is X"), not one from the page's item (filled in when the rule runs). */
const presetRef = (rule: FilterRule) => (rule.operator === "is" && rule.value && !rule.value.startsWith(PAGE_ITEM) ? rule.value : undefined);

const op = (id: FilterOperator, label: string, needsValue = true): OperatorSpec => ({ id, label, needsValue });
const EMPTY_OPS = [op("isEmpty", "is empty", false), op("isNotEmpty", "is not empty", false)];
const TEXT_OPS = [op("contains", "contains"), op("notContains", "does not contain"), op("is", "is"), op("isNot", "is not"), ...EMPTY_OPS];

const str = (v: FieldValue) => (typeof v === "string" ? v : "");
const list = (v: FieldValue) => stringList(v);
const single = (key: string, label = key) => [{ key, label }];
/** A text's group, the whitespace around it ignored. */
const textGroup = (text: string) => single(text.trim());
/** A date & time's day as the user sees it (local "YYYY-MM-DD"; values are stored in UTC). */
const localDay = (v: FieldValue) => {
  const d = new Date(str(v));
  return Number.isNaN(d.getTime()) ? str(v).slice(0, 10) : formatDate(d);
};
/** The day a date or date & time value falls on, "" for none. */
const dayOf = (field: FieldDef, v: FieldValue) => (!str(v) ? "" : field.kind === "datetime" ? localDay(v) : str(v));

/** A number compared with another, in words: below (<), above (>). */
const NUMBER_OPS = [op("lt", "below"), op("gt", "above")];

// An AI field has no rules of its own: it behaves as the kind of its output (`valueKind`: text, a number or Markdown).
const KIND_RULES: Record<ValueKind, KindRules> = {
  string: {
    operators: TEXT_OPS,
    text: (_, v) => str(v),
    sortKey: (_, v) => str(v).toLowerCase() || null,
    groupKeys: (_, v) => textGroup(str(v)),
    groupValue: (key) => key,
  },
  markdown: {
    operators: [op("contains", "contains"), op("notContains", "does not contain"), ...EMPTY_OPS],
    text: (_, v) => (typeof v === "string" ? markdownPlainText(v) : ""),
    sortKey: (_, v) => (typeof v === "string" ? markdownPlainText(v).toLowerCase() : null),
  },
  html: {
    operators: [op("contains", "contains"), op("notContains", "does not contain"), ...EMPTY_OPS],
    text: (_, v) => (typeof v === "string" ? htmlPlainText(v) : ""),
    sortKey: (_, v) => (typeof v === "string" ? htmlPlainText(v).toLowerCase() || null : null),
  },
  number: {
    operators: [op("is", "is"), op("isNot", "is not"), ...NUMBER_OPS, ...EMPTY_OPS],
    text: (_, v) => (typeof v === "number" ? String(v) : ""),
    sortKey: (_, v) => (typeof v === "number" ? v : null),
    groupKeys: (_, v) => single(typeof v === "number" ? String(v) : ""),
    groupValue: (key) => Number(key),
  },
  date: {
    operators: [op("is", "is"), op("before", "is before"), op("after", "is after"), ...EMPTY_OPS],
    text: (_, v) => str(v),
    sortKey: (_, v) => str(v) || null,
    groupKeys: (_, v, __, by) => {
      const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(str(v));
      return m ? [dateGroup(+m[1], +m[2], +m[3], null, by)] : single(str(v));
    },
    groupValue: dateGroupValue,
  },
  datetime: {
    operators: [op("is", "is on"), op("before", "is before"), op("after", "is after"), ...EMPTY_OPS],
    text: (_, v) => (str(v) ? localDay(v) : ""),
    sortKey: (_, v) => str(v) || null,
    groupKeys: (_, v, __, by) => {
      if (!str(v)) return single("");
      const d = new Date(str(v));
      if (!Number.isNaN(d.getTime())) return [dateGroup(d.getFullYear(), d.getMonth() + 1, d.getDate(), d.getHours(), by)];
      const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(str(v));
      return m ? [dateGroup(+m[1], +m[2], +m[3], null, by)] : single(str(v).slice(0, 10));
    },
  },
  checkbox: {
    preset: (rule) => {
      if (rule.operator === "isChecked" || rule.operator === "isNotChecked") return rule.operator === "isChecked";
      const v = rule.value.trim().toLowerCase();
      return rule.operator === "is" && (v === "true" || v === "false") ? v === "true" : undefined;
    },
    // "is" takes true or false, so a value from the page's item can choose.
    operators: [op("isChecked", "is checked", false), op("isNotChecked", "is not checked", false), op("is", "is")],
    text: (_, v) => (v === true ? "yes" : "no"),
    sortKey: (_, v) => (v === true ? 1 : 0),
    groupKeys: (_, v) => (v === true ? single("yes", "Checked") : single("no", "Not checked")),
    groupValue: (key) => key === "yes",
    allGroups: () => [...single("yes", "Checked"), ...single("no", "Not checked")],
  },
  image: {
    operators: EMPTY_OPS,
    text: (_, v) => str(v),
    sortKey: (_, v) => (v ? 1 : 0),
  },
  item: {
    preset: presetRef,
    operators: [op("is", "is"), op("isNot", "is not"), ...EMPTY_OPS],
    text: (f, v, ctx) => (typeof v === "string" && v ? ctx.refLabel(f, v) : ""),
    sortKey: (f, v, ctx) => (typeof v === "string" && v ? ctx.refLabel(f, v).toLowerCase() : null),
    groupKeys: (f, v, ctx) => (typeof v === "string" && v ? single(v, ctx.refLabel(f, v)) : single("")),
    groupValue: (key) => key,
  },
  // Contains: any part of one entry ("las" in "classic", never across two); includes: a whole entry, whatever its case.
  string_list: {
    operators: [op("contains", "contains"), op("notContains", "does not contain"), op("is", "includes"), op("isNot", "does not include"), ...EMPTY_OPS],
    text: (_, v) => list(v).join(", "),
    sortKey: (_, v) => list(v).join(", ").toLowerCase() || null,
    groupKeys: (_, v) => {
      // Entries differing only in the whitespace around them are one, and the item is in its group once.
      const entries = [...new Set(list(v).map((s) => s.trim()).filter(Boolean))];
      return entries.length ? entries.map((s) => ({ key: s, label: s })) : single("");
    },
    groupValue: (key) => [key],
  },
  // Matched by an entry; sorted by the sum of its entries; grouped by each entry (an item is in the group of each).
  number_list: {
    operators: [op("is", "includes"), op("isNot", "does not include"), ...EMPTY_OPS],
    text: (_, v) => numberList(v).join(", "),
    sortKey: (_, v) => {
      const ns = numberList(v);
      return ns.length ? ns.reduce((a, b) => a + b, 0) : null;
    },
    groupKeys: (_, v) => (numberList(v).length ? numberList(v).map((n) => ({ key: String(n), label: String(n) })) : single("")),
    groupValue: (key) => [Number(key)],
  },
  // Items match by their text; sorted by how far along (share done), empty last.
  // As a list of text, by its entries' text: contains any part, includes a whole entry.
  checklist: {
    operators: [op("contains", "contains"), op("notContains", "does not contain"), op("is", "includes"), op("isNot", "does not include"), ...EMPTY_OPS],
    text: (_, v) => checklistItems(v).map((i) => i.text).join(", "),
    sortKey: (_, v) => {
      const items = checklistItems(v);
      return items.length ? items.filter((i) => i.done).length / items.length : null;
    },
  },
  item_list: {
    preset: (rule, current) => {
      const id = presetRef(rule);
      return id === undefined ? undefined : [...((current as string[] | undefined) ?? []), id];
    },
    operators: [op("is", "includes"), op("isNot", "does not include"), ...EMPTY_OPS],
    text: (f, v, ctx) => list(v).map((id) => ctx.refLabel(f, id)).join(", "),
    sortKey: (f, v, ctx) => list(v).map((id) => ctx.refLabel(f, id)).join(", ").toLowerCase() || null,
    groupKeys: (f, v, ctx) => (list(v).length ? list(v).map((id) => ({ key: id, label: ctx.refLabel(f, id) })) : single("")),
    groupValue: (key) => [key],
  },
  // Values are the computed results (filled in before the query runs): numbers sort as numbers.
  component: {
    operators: TEXT_OPS,
    text: (_f, v) => (v == null ? "" : String(v)),
    sortKey: (_f, v) => (typeof v === "number" ? v : v == null || v === "" ? null : String(v).toLowerCase()),
    groupKeys: (_f, v) => textGroup(v == null ? "" : String(v)),
  },
};

/** Whether a result is grouped (several groups, or one that isn't the whole list). */
export const isGrouped = (result: QueryResult) => result.groups.length > 1 || result.groups[0]?.key !== "";

/**
 * Filter operators offered for a field kind. Not "between" (dates: a day, week, month, year or
 * range, both days included), which only the filter's date period sets (domain/datePeriod.ts).
 */
export const operatorsFor = (kind: ValueKind) => KIND_RULES[kind].operators;

/** A field's kind rules: those of the kind its values behave as (an AI field's output). */
const rulesOf = (field: Pick<FieldDef, "kind" | "output">) => KIND_RULES[valueKind(field)];

/**
 * The values a new item needs to land in a group (the grouped-by field set to the group's
 * value); empty for the "(empty)" group or a field whose groups can't be targeted (date & time).
 */
export function groupPreset(collection: Collection, query: ViewQuery, groupKey: string): Record<string, FieldValue> {
  const field = query.groupBy ? collection.fields.find((f) => f.id === query.groupBy) : undefined;
  // Not an AI field: its values are generated.
  const toValue = field && field.kind !== "ai" && rulesOf(field).groupValue;
  return field && toValue && groupKey !== "" ? { [field.id]: toValue(groupKey) } : {};
}

/**
 * Filter values taken from the page's item, for blocks on item pages ("Author is this item"):
 * the item itself, or one of its fields' values: what a reference field points to ("Genre is this
 * item's Genre") or a value to compare with ("Year > this item's Year"). Shown by name, never as code.
 */
export const PAGE_ITEM = "$item";
export const pageItemField = (fieldId: string) => `${PAGE_ITEM}.${fieldId}`;

/** Whether a filter value is taken from the page's item. */
export const isPageValue = (value: string) => value === PAGE_ITEM || value.startsWith(`${PAGE_ITEM}.`);

/** Filters with page-item values filled in from the page's item (no page: they match nothing). */
export function resolvePageValues(filters: FilterRule[], page: Item | null): FilterRule[] {
  const anchored = (r: FilterRule) => r.operator === "between" && splitAnchor(r.value).fieldId !== null;
  if (!filters.some((r) => isPageValue(r.value) || anchored(r))) return filters;
  return filters.map((r) => {
    // Counted from today: as it is (a block's, `blockPeriod`, said so already).
    if (anchored(r) && splitAnchor(r.value).fieldId === FROM_NOW) return { ...r, value: splitAnchor(r.value).value };
    // A period counted from the page's item's date: its days from that date (none: matches nothing).
    if (anchored(r)) {
      const { value, fieldId } = splitAnchor(r.value);
      const moment = page ? momentOfValue(page.values[fieldId!]) : null;
      const period = moment ? resolveAnchored(value, moment) : null;
      if (period) return { ...r, value: `${period.start}..${period.end}` };
      return { ...r, value: `${ERROR_PREFIX}${page ? "This item has no date to count the period from" : "A period counted from the page's item: only on an item page"}` };
    }
    if (!isPageValue(r.value)) return r;
    const v = r.value === PAGE_ITEM ? page?.id : page?.values[r.value.slice(PAGE_ITEM.length + 1)];
    const text = typeof v === "string" || typeof v === "number" || typeof v === "boolean" ? String(v) : "";
    // The page's item has no such value (no Mentor): "Author is its Mentor" matches nothing, not everything
    // (a rule with an empty value doesn't filter yet); "is not" it holds for every item.
    if (page && text === "" && r.operator !== "isNot") return { ...r, value: `${ERROR_PREFIX}This item has no value there` };
    return { ...r, value: text };
  });
}

/** Whether a filter value holds {{ }} code (raw text, worked out when the filter runs: resolveFilterValues). */
export const hasSections = (value: string) => /\{\{[\s\S]*?\}\}/.test(value);

/** The page a block is on, for its filter values: its item, as $item in {{ }} code. */
export interface FilterPage {
  collection: Collection;
  item: Item;
  refLabel: RefLabel;
}

/**
 * A filter value's {{ }} sections worked out, as if the result had been typed: `{{ 1 == 1 }}`
 * gives "true", `{{ new Date().toISOString().slice(0, 10) }}` today. They read $now, and on an
 * item page that page's item as $item; not a block's names. A failing section, or one reading
 * what isn't there, gives "⚠ message" (ERROR_PREFIX), which matches nothing.
 */
export function filterCodeValue(value: string, page: FilterPage | null): string {
  if (!hasSections(value)) return value;
  const names = dollarNames(value);
  const unknown = names.find((n) => n !== "now" && n !== "item");
  if (unknown) return `${ERROR_PREFIX}$${unknown} isn't available in a filter: only $now, and $item on an item page`;
  if (names.includes("item") && !page) return `${ERROR_PREFIX}$item is the page's item: only in a block on an item page`;
  const result = render({ code: value, output: "string" }, page?.item, page ? fieldLookup(page.collection, page.item, page.refLabel) : undefined);
  const text = result == null ? "" : String(result);
  const warning = splitWarnings(text);
  return warning.length > 1 ? ERROR_PREFIX + warning[1] : text.trim();
}

/** Filters with page-item values and {{ }} code worked out for the page (none: a collection view). */
export function resolveFilterValues(filters: FilterRule[], page: FilterPage | null): FilterRule[] {
  const resolved = resolvePageValues(filters, page?.item ?? null);
  if (!resolved.some((r) => hasSections(r.value))) return resolved;
  return resolved.map((r) => (hasSections(r.value) ? { ...r, value: filterCodeValue(r.value, page) } : r));
}

/**
 * Why a rule's value (as typed, or as its code works out) can't be compared, or undefined: a
 * checkbox takes true or false, a number a number, a date yyyy-mm-dd. Shown at the input; such a
 * rule matches nothing (never silently the wrong items).
 */
export function filterValueProblem(field: FieldDef, operator: FilterOperator, value: string): string | undefined {
  if (value.startsWith(ERROR_PREFIX)) return value.slice(ERROR_PREFIX.length);
  const v = value.trim();
  const kind = valueKind(field);
  if (v === "" || isPageValue(v)) return undefined;
  if (operator === "between") return (kind === "date" || kind === "datetime") && resolveRange(splitAnchor(v).value) ? undefined : "A period is yyyy-mm-dd..yyyy-mm-dd (or yyyy-mm-ddTHH:MM..yyyy-mm-ddTHH:MM), day-n..day+0 (hour, minute), week, month or year+0..day+0 (so far), or hour, day, week, month or year +/- a number";
  const compares = operator === "is" || operator === "isNot" || operator === "gt" || operator === "lt" || operator === "before" || operator === "after";
  if (!compares) return undefined;
  if (kind === "checkbox" && !/^(true|false)$/i.test(v)) return "A checkbox is true or false";
  if (kind === "number" && !Number.isFinite(Number(v))) return "Not a number";
  if ((kind === "date" || kind === "datetime") && !/^\d{4}-\d{2}-\d{2}$/.test(v)) return "A date is yyyy-mm-dd";
  return undefined;
}

/**
 * The values a new item needs to pass the reference and checkbox rules of a filter ("Author is X"
 * sets X, "Done is checked" ticks it), so an item added to a filtered list shows up in it.
 */
export function filterPreset(collection: Collection, filters: FilterRule[], inherited: FilterRule[] = []): Record<string, FieldValue> {
  const preset: Record<string, FieldValue> = {};
  // Only rules every listed item meets (an Or rule's alternatives aren't required).
  for (const rule of requiredRules(filterTree([inherited, filters]))) {
    const field = collection.fields.find((f) => f.id === rule.fieldId);
    const value = field && rulesOf(field).preset?.(rule, preset[field.id]);
    if (field && value !== undefined) preset[field.id] = value;
  }
  return preset;
}

/** The fields a filter's rules can be on: the pickable ones and the item itself ("Item is This Book"). */
export const filterFields = (collection: Collection): FieldDef[] => [...pickableFields(collection), selfField(collection)];

/** Whether items can be grouped by fields of this kind. */
export const isGroupable = (field: Pick<FieldDef, "kind" | "output">) => !!rulesOf(field).groupKeys;

/** A field's value on an item as text (as filters and search read it: a date as yyyy-mm-dd, a reference by its label). */
export const fieldText = (field: FieldDef, item: Item, ctx: QueryContext): string => rulesOf(field).text(field, item.values[field.id] ?? null, ctx);

/** The groups an item falls in by a field, as grouping makes them (none for a field that can't group). */
export const groupKeysOf = (field: FieldDef, item: Item, ctx: QueryContext): { key: string; label: string }[] =>
  rulesOf(field).groupKeys?.(field, fieldValue(item, field), ctx) ?? [];

/** Fields usable for sorting, including the pseudo fields. */
export function sortableFields(collection: Collection): { id: string; name: string }[] {
  return [
    { id: TITLE, name: "Title" },
    ...collection.fields.map((f) => ({ id: f.id, name: f.name })),
    { id: UPDATED, name: "Last updated" },
    { id: CREATED, name: "Created" },
  ];
}

/** Every item list starts here: no filters, sorted by title, not grouped. */
export function defaultQuery(): ViewQuery {
  return { filters: [], sort: [{ fieldId: TITLE, direction: "asc" }], groupBy: null };
}

/** Time order: the collection's first date or date & time field, ascending (the last row is the latest); null without one. */
export function timeSort(collection: Collection): SortRule[] | null {
  // The same array each time for a collection: a block's query is memoized on its sort (a new one re-ran a chart or map).
  if (timeSorts.has(collection)) return timeSorts.get(collection)!;
  const field = collection.fields.find((f) => f.kind === "date" || f.kind === "datetime");
  const sort: SortRule[] | null = field ? [{ fieldId: field.id, direction: "asc" }] : null;
  timeSorts.set(collection, sort);
  return sort;
}
const timeSorts = new WeakMap<Collection, SortRule[] | null>();

// --- Evaluation -----------------------------------------------------------------------

/** No value: null, empty text or an empty list (an unchecked box is a value). */
export function isEmptyValue(v: FieldValue | undefined) {
  return v == null || v === "" || (Array.isArray(v) && v.length === 0);
}

function matches(field: FieldDef, value: FieldValue, rule: FilterRule, ctx: QueryContext): boolean {
  const arg = rule.value.trim();
  const kind = valueKind(field);
  // A value that can't be compared (failing code, "maybe" for a checkbox) matches nothing.
  if (filterValueProblem(field, rule.operator, arg)) return false;
  // The value as text, only computed by the operators that compare text.
  let cached: string | undefined;
  const text = () => (cached ??= rulesOf(field).text(field, value, ctx).toLowerCase());
  switch (rule.operator) {
    case "isEmpty":
      return isEmptyValue(value);
    case "isNotEmpty":
      return !isEmptyValue(value);
    case "isChecked":
      return value === true;
    case "isNotChecked":
      return value !== true;
    case "contains":
    case "notContains": {
      // A list by each entry alone: "p,b" is in no entry of aap, boot.
      const needle = arg.toLowerCase();
      const found =
        kind === "string_list"
          ? list(value).some((s) => s.toLowerCase().includes(needle))
          : kind === "checklist"
            ? checklistItems(value).some((i) => i.text.toLowerCase().includes(needle))
            : text().includes(needle);
      return rule.operator === "contains" ? found : !found;
    }
    case "is":
    case "isNot": {
      let equal: boolean;
      if (kind === "number") equal = typeof value === "number" && value === Number(arg);
      else if (kind === "item") equal = value === arg;
      else if (kind === "item_list") equal = list(value).includes(arg);
      else if (kind === "number_list") equal = arg.trim() !== "" && numberList(value).includes(Number(arg));
      else if (kind === "string_list") equal = list(value).some((s) => s.trim().toLowerCase() === arg.trim().toLowerCase());
      else if (kind === "checklist") equal = checklistItems(value).some((i) => i.text.trim().toLowerCase() === arg.trim().toLowerCase());
      else if (kind === "datetime") equal = dayOf(field, value) === arg;
      else if (kind === "checkbox") equal = (value === true) === (arg.toLowerCase() === "true");
      else equal = text().trim() === arg.toLowerCase();
      return rule.operator === "is" ? equal : !equal;
    }
    case "gt":
      return typeof value === "number" && value > Number(arg);
    case "lt":
      return typeof value === "number" && value < Number(arg);
    case "before":
      return !!dayOf(field, value) && dayOf(field, value) < arg;
    case "after":
      return !!dayOf(field, value) && dayOf(field, value) > arg;
    case "between": {
      const period = resolveRange(arg);
      if (!period || !str(value)) return false;
      // A date & time in a period of minutes by its minute; anything else by its day.
      if (kind === "datetime" && inMinutes(period)) {
        const t = new Date(str(value));
        const minute = Number.isNaN(t.getTime()) ? "" : formatMinute(t);
        return !!minute && minute >= period.start && minute <= period.end;
      }
      const day = dayOf(field, value);
      return !!day && day >= period.start.slice(0, 10) && day <= period.end.slice(0, 10);
    }
  }
}

/** Whether a value satisfies one filter rule (its operator, its value as entered): what filtering an item by that field does. */
export const ruleMatches = (field: FieldDef, value: FieldValue, rule: FilterRule, ctx: QueryContext): boolean => matches(field, value, rule, ctx);

function sortKey(collection: Collection, item: Item, field: FieldDef | string | undefined, ctx: QueryContext): string | number | null {
  if (field === TITLE) return itemLabel(collection, item).toLowerCase();
  if (field === UPDATED) return item.updatedAt;
  if (field === CREATED) return item.createdAt;
  return typeof field === "object" ? rulesOf(field).sortKey(field, item.values[field.id] ?? null, ctx) : null;
}

/**
 * Texts in natural order (digit runs by their value: "Item 2" before "Item 10"), as localeCompare with
 * `numeric`, but with one collator: localeCompare with options builds one for each comparison.
 */
export const naturalCompare = new Intl.Collator(undefined, { numeric: true }).compare;
/** Text by its letters alone, case and accents aside (names in pickers and lists), with one collator as naturalCompare. */
export const looseCompare = new Intl.Collator(undefined, { sensitivity: "base" }).compare;
/** looseCompare, numbers by their value ("9" before "10"): sortable tables of names and counts. */
export const looseNaturalCompare = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" }).compare;

function compareKeys(a: string | number | null, b: string | number | null): number {
  if (a === b) return 0;
  if (a === null) return 1; // empty values last, whatever the direction
  if (b === null) return -1;
  if (typeof a === "number" && typeof b === "number") return a - b;
  return naturalCompare(String(a), String(b));
}

/**
 * Two groups in the order a query lists them: by their value (either way; dates by their keys, which sort as time does, the
 * rest by their labels), the largest first, or a custom order (`custom`: their keys); the "(empty)" group (key "") always last.
 */
export function compareGroups(
  a: { key: string; label: string; count: number },
  b: { key: string; label: string; count: number },
  order: GroupOrder,
  isDate: boolean,
  custom: string[] = [],
): number {
  if (a.key === "" || b.key === "") return a.key === "" ? 1 : -1;
  if (order === "count" && a.count !== b.count) return b.count - a.count;
  // Custom: in the order chosen; groups it doesn't list yet (new values) after them, A to Z.
  if (order === "custom") {
    const ia = custom.indexOf(a.key);
    const ib = custom.indexOf(b.key);
    if (ia >= 0 || ib >= 0) return ia < 0 ? 1 : ib < 0 ? -1 : ia - ib;
    return isDate ? compareKeys(a.key, b.key) : compareKeys(a.label, b.label);
  }
  return (isDate ? compareKeys(a.key, b.key) : compareKeys(a.label, b.label)) * (order === "desc" ? -1 : 1);
}

/** Two items' sort keys compared: the first key that differs decides; empty values stay last in both directions. */
function compareSortKeys(desc: boolean[], a: (string | number | null)[], b: (string | number | null)[]): number {
  for (let i = 0; i < desc.length; i++) {
    const c = a[i] === null || b[i] === null ? compareKeys(a[i], b[i]) : compareKeys(a[i], b[i]) * (desc[i] ? -1 : 1);
    if (c !== 0) return c;
  }
  return 0;
}

/**
 * Two items compared as a query's sort orders them (applyQuery's order): for merging lists that are each in that order
 * (a merged collection's parts, domain/mergedCollection.ts). Keys are worked out once per item.
 */
export function sortComparator(collection: Collection, sort: SortRule[], ctx: QueryContext): (a: Item, b: Item) => number {
  const fieldsById = new Map(pickableFields(collection).map((f) => [f.id, f]));
  const sortBy = sort.map((rule) => ({ field: rule.fieldId.startsWith("$") ? rule.fieldId : fieldsById.get(rule.fieldId), desc: rule.direction === "desc" }));
  const desc = sortBy.map((s) => s.desc);
  const keys = new WeakMap<Item, (string | number | null)[]>();
  const keysOf = (item: Item) => {
    let k = keys.get(item);
    if (!k) keys.set(item, (k = sortBy.map((s) => sortKey(collection, item, s.field, ctx))));
    return k;
  };
  return (a, b) => compareSortKeys(desc, keysOf(a), keysOf(b));
}

/**
 * Whether an item passes a filter (and the one it builds on: `inherited`), as a test for many
 * items: rules are paired with their fields once; a rule on a field that no longer exists, or
 * without its value yet, doesn't take part (domain/filterTree.ts).
 */
export function filterOf(collection: Collection, filters: FilterRule[], ctx: QueryContext, inherited: FilterRule[] = []): (item: Item) => boolean {
  const byId = new Map(filterFields(collection).map((f) => [f.id, f]));
  // {{ }} code not worked out yet (a reference field's choice filter: no page) is worked out here.
  const paired = (rules: FilterRule[]) =>
    resolveFilterValues(rules, null).flatMap((rule) => {
      const field = byId.get(rule.fieldId);
      return field && !waitsForValue(field, rule) ? [{ ...rule, field }] : [];
    });
  const tree = filterTree([paired(inherited), paired(filters)]);
  return (item) => holds(tree, (rule) => matches(rule.field, fieldValue(item, rule.field), rule, ctx));
}

/** A rule still without the value its operator needs (just added): it doesn't filter yet. */
export const waitsForValue = (field: FieldDef, rule: FilterRule) =>
  rule.value.trim() === "" && !!operatorsFor(valueKind(field)).find((o) => o.id === rule.operator)?.needsValue;

/** Applies a query (plus an optional free-text search) to a collection's items. */
export function applyQuery(
  collection: Collection,
  items: Item[],
  query: ViewQuery,
  ctx: QueryContext,
  search = "",
): QueryResult {
  const fieldsById = new Map(pickableFields(collection).map((f) => [f.id, f]));
  const needle = search.trim().toLowerCase();

  const passes = filterOf(collection, query.filters, ctx, query.inherited);
  const filtered = items.filter((item) => {
    if (!passes(item)) return false;
    if (!needle) return true;
    return collection.fields.some((f) => rulesOf(f).text(f, item.values[f.id] ?? null, ctx).toLowerCase().includes(needle));
  });

  // Keys are computed once per item, not in every comparison.
  const sortBy = query.sort.map((rule) => ({
    field: rule.fieldId.startsWith("$") ? rule.fieldId : fieldsById.get(rule.fieldId),
    desc: rule.direction === "desc",
  }));
  const keyed = filtered.map((item) => ({ item, keys: sortBy.map((s) => sortKey(collection, item, s.field, ctx)) }));
  const desc = sortBy.map((s) => s.desc);
  keyed.sort((a, b) => compareSortKeys(desc, a.keys, b.keys));
  const sorted = keyed.map((k) => k.item);

  return { groups: groupItems(collection, sorted, query, ctx), total: sorted.length };
}

/**
 * Items (already filtered and sorted) in the groups of a query: the groups of its field, ordered as it says
 * (a date's by its part: year, month, …), the "(empty)" group last; one group of all when it groups by none.
 * Also where a remote collection's rows are grouped by a date part, in the app (domain/sources.ts groupsInApp).
 */
export function groupItems(collection: Collection, sorted: Item[], query: ViewQuery, ctx: QueryContext): ItemGroup[] {
  const groupField = query.groupBy ? pickableFields(collection).find((f) => f.id === query.groupBy) : undefined;
  const groupKeys = groupField && rulesOf(groupField).groupKeys;
  if (!groupField || !groupKeys) return [{ key: "", label: "", items: sorted }];

  // A date's groups: by what the query says (a date has no hours).
  const by = query.groupDate === "hour" && groupField.kind !== "datetime" ? "day" : query.groupDate;
  const groups = new Map<string, ItemGroup>();
  for (const item of sorted) {
    for (const { key, label } of groupKeys(groupField, fieldValue(item, groupField), ctx, by)) {
      const group = groups.get(key) ?? { key, label: label || "(empty)", items: [] };
      group.items.push(item);
      groups.set(key, group);
    }
  }
  // Groups by value (either direction) or size, the "(empty)" group always last.
  const order = query.groupOrder ?? "asc";
  const isDate = groupField.kind === "date" || groupField.kind === "datetime";
  const ordered = [...groups.values()].sort((a, b) => compareGroups({ ...a, count: a.items.length }, { ...b, count: b.items.length }, order, isDate, query.groupCustom));
  return ordered;
}

/**
 * A grouped result with its empty groups too (a table's "Show empty groups": a to-do list keeps its "Not checked" group,
 * to add to, when everything is checked): every group the field's kind can make (`allGroups`) and every group some item of
 * `all` (the collection's items, unfiltered) is in, without items, in the query's order of groups. The "(empty)" group
 * only when it has items. A result not grouped by a field is returned as it is.
 */
export function withEmptyGroups(collection: Collection, result: QueryResult, all: Item[], query: ViewQuery, ctx: QueryContext): QueryResult {
  const field = query.groupBy ? pickableFields(collection).find((f) => f.id === query.groupBy) : undefined;
  const rules = field && rulesOf(field);
  if (!field || !rules?.groupKeys) return result;
  const shown = new Set(result.groups.map((g) => g.key));
  const extra = new Map<string, ItemGroup>();
  const add = (key: string, label: string) => key !== "" && !shown.has(key) && !extra.has(key) && extra.set(key, { key, label, items: [] });
  for (const g of rules.allGroups?.(field) ?? []) add(g.key, g.label);
  for (const g of groupItems(collection, all, { ...query, groupOrder: "asc" }, ctx)) add(g.key, g.label);
  if (extra.size === 0) return result;
  const order = query.groupOrder ?? "asc";
  const isDate = field.kind === "date" || field.kind === "datetime";
  const groups = [...result.groups, ...extra.values()].sort((a, b) => compareGroups({ ...a, count: a.items.length }, { ...b, count: b.items.length }, order, isDate, query.groupCustom));
  return { ...result, groups };
}

/** A value a filter rule's box offers, as the items have it, and how many items have it. */
export interface ValueOption {
  value: string;
  count: number;
}

/**
 * Whether a rule's value box offers the field's existing values: only where picking one means just that
 * value, is / is not ("Genre is ▾"; for a list, includes / does not include: "Tags includes ▾"). Contains
 * (any part) and below / above (a threshold) are typed. Item fields pick from items already; long text,
 * dates and checkboxes offer none.
 */
export function offersValues(field: FieldDef, operator: FilterOperator): boolean {
  switch (valueKind(field)) {
    case "string":
    case "string_list":
    case "checklist":
    case "number":
    case "number_list":
      return operator === "is" || operator === "isNot";
    default:
      return false;
  }
}

/** The most values a box offers. */
export const MAX_VALUE_OPTIONS = 1000;

/**
 * The existing values a rule's box offers (`offersValues`), from these items: each distinct value
 * (a list's each entry, as grouping makes them), most common first, then A–Z. None when almost every
 * value is different (titles, notes: no help in picking) or there are too many.
 */
export function valueOptions(field: FieldDef, items: readonly Item[]): ValueOption[] {
  // A checklist isn't grouped, but offers its entries' text as a list of text does.
  const keys: KindRules["groupKeys"] =
    valueKind(field) === "checklist" ? (_f, v) => checklistItems(v).map((i) => ({ key: i.text.trim(), label: i.text })) : rulesOf(field).groupKeys;
  if (!keys) return [];
  const counts = new Map<string, number>();
  let valued = 0;
  for (const item of items) {
    const found = keys(field, fieldValue(item, field), { refLabel: () => "" }).filter((k) => k.key !== "");
    if (found.length) valued += 1;
    for (const { key } of found) counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return chosenOptions([...counts].map(([value, count]) => ({ value, count })), valued);
}

/** Values as offered: most common first, then A–Z; none when they hardly repeat (more than 20 and more than half the valued items) or are too many. */
export function chosenOptions(options: ValueOption[], valued: number): ValueOption[] {
  if (options.length > MAX_VALUE_OPTIONS || (options.length > 20 && options.length * 2 > valued)) return [];
  return [...options].sort((a, b) => b.count - a.count || a.value.localeCompare(b.value));
}
