# Views and workspace

How collection views, blocks, tabs and tiling work.

## Views (how a collection's items are listed)

Extension points are registries, not special cases in pages:

- **Query** (`app/src/domain/query.ts`): filters, sort, grouping as plain data (`ViewQuery`) plus a pure
  `applyQuery()`. Everything field-kind specific (filter operators, sort key, group keys, text for
  search) is in one `KIND_RULES` table: a new field kind or operator is added there. Pseudo fields
  `$title`, `$updated`, `$created` can be sorted on; the default query sorts by `$title`.
  A sort has levels (`ViewQuery.sort`, a list): the first decides, each next one orders what the ones above leave equal
  ("by date, then by title"). The Sort panel lists them ("Sort by", "Then by", each field once, Add sort level); a table's
  column header puts its field first (turning its direction when it already was first) and keeps the other levels after
  it, and shows its arrow on the first level only.
  A block type can have a default sort of its own (`DEFAULT_SORTS` by kind in `domain/blockSort.ts`, pure so the headless
  API's view-items route applies it too; `blockSort` / `isDefaultBlockSort` live there): a chart block (every chart kind, a
  stat's Last / First / Previous value too) and a map block, whose sort was not chosen, run in time order, ascending by the
  collection's first date or date & time field (`timeSort`; for blocks of several collections, the merged first one),
  so "Last" is the latest and a route follows time. Without a date field, and for every other block type, the default
  stays the title. **A chosen sort is always honoured**: whatever picks a sort (the Sort panel, a column header, an API block
  that gives a `sort`) marks the block `sortChosen: true` (`withQuery`, `ViewBlock.sortChosen`), Title included; a marked block
  never gets the default. New blocks are stored with the title sort and no marker (= unset). Legacy: blocks stored before the
  marker with exactly the title sort (or none) can't be told from a deliberate Title, and are read as unset (a one-time
  ambiguity of old data; picking the sort again marks them). The Sort button is marked (blue) only when the sort in effect
  differs from the block type's default (an explicit Title on a chart is marked), and the Sort panel shows the sort in effect.
  A remote collection gets the default like any sort (it goes to the source when the date column can be sorted).
  **Group order** (Sort and group): Ascending, Descending, Most items first, or **Custom** (`groupOrder` "custom", the keys
  in order in `ViewQuery.groupCustom`, stored on the block): the block's groups as a list to drag into order
  (`views/GroupOrderList.tsx`, `useReorder`), starting as the order shown; a group it doesn't list yet (a new value) comes
  after the listed ones, A to Z, until it is moved; "(empty)" stays last (`compareGroups`). Not for a remote collection (its
  source orders the groups: sent as Ascending).
  **Text groups** (text, list of text, component values) ignore the whitespace around a value: " a" and "a" are one group,
  a blank one is "(empty)"; "is" ignores it too, so filtering by a group finds all of it. Not a remote collection's (its
  source groups).
  **Group by a date or date & time field** (`domain/groupDate.ts`, `ViewQuery.groupDate`, stored on the block as
  `groupDate`, absent = day): by year, month, week (Sunday to Saturday, week 1 holds 1 January: the date filter's `weekNumber`, one implementation), day or
  hour (date & time only; a date falls back to day), chosen in "Group dates by" beside Group by. A group's key sorts as time
  does (`2026`, `2026-10`, `2026-W44`, `2026-10-28`, `2026-10-28T14`) and Group order sorts by keys, so groups run
  chronologically; its label reads out ("October 2026", "Week 44, 2026", "28 Oct 2026, 14:00"). A date & time is grouped in
  the device's time zone. Items without a date form the "(empty)" group, always last. A remote collection's date column
  groups too: its source groups by the value itself (a day, as before; its keys read out as dates), so by year, month,
  week or hour the app does it (`groupsInApp` in `domain/sources.ts`, no connector change). The same goes for a rule
  (with its value), sort or grouping on a field the source can't work out: a column's field shown as another type (text
  as a number, ...: the source would compare its own values) or a component field (`queriedInApp`; together
  `queriesInApp`). Then `sourceQuery` leaves the grouping out (and the group order, which is the app's), sorts only
  by what the source can, and makes such a rule hold for every row (`{ and: [] }`; a filter has no "not", so the source
  keeps at least the rows the query keeps); the block loads every row as a chart does (`useRemoteResult`
  `everything`: pages of `MAX_SOURCE_PAGE` rows one after the other, the loading bar with its Cancel) and `applyQuery`
  runs the query over the rows in so far (`appQuery`: its rules, sorts and grouping on what can be filtered, sorted or
  grouped, by the source or here; labels, order and the "(empty)" group the local ones), shown at most once a second
  while loading. The search still goes to the source. Until every row is in the total is the source's; stopped, the
  result stays, the block says "Of the rows loaded so far: n of N" and "Load all rows" goes on. A block that shows no
  groups (a chart) loads nothing extra for a date part. In a merged block a remote part needing it reads all its rows
  and is queried as a native part (`mergedRows.ts` `readInApp`).
  A filter value may hold `{{ }}` code, typed and shown as raw text (the one place besides
  components where code runs): `resolveFilterValues` / `filterCodeValue` work it out when the filter
  runs, as if its result had been typed (`{{ 1 == 1 }}` is "true"), reading `$now` and, on an item
  page, the page's item as `$item`. A value that can't be compared (failing code, "maybe" for a
  checkbox, text for a number; `filterValueProblem`) is shown as invalid at its input and matches
  nothing, never the wrong items (so does a value from the page's item that it doesn't have: "Author is this Book's Mentor" on a Book without one). The value input is text for every kind (the braces must be typable);
  under it, what the code works out to ("= true").
- **The collections a block lists** (`BlockMenus`, Block settings): a collection view's block lists the view's collection, or the entries
  of one of its list fields (a **Collection** dropdown, shown when it has one; normalized for those: `normalizeView` with the collections); an
  item page's block one collection, picked in a single-select **Collection** dropdown (the store's collections, Backlinks and every list
  field's entries); a dashboard's block one or several (a **Collections** multi-select; a list field's entries only alone: chosen with
  others, the one chosen last stays). `collectionIds` is read (merged, `listedCollection`) only for a
  block on a dashboard (`BlockPlace` "dashboard").
- **Several collections in one block** (dashboards only): the block's Collections picker (Block settings) reads them as one read-only collection, fields
  merged by name, Collection / Title / Created / Updated always there, Fields → Merge fields by hand, the dashboard's filter on its
  columns, a page at a time from every part, a chart over all rows: docs/features.md "Several collections in one block". Choosing other collections (more, fewer, another one) keeps the block's type and its type's options (field ids found again by name: `carryOptions`); filter, sort and fields start afresh (down to one: a plain block of it). The picker offers no Backlinks; the block always stores `collectionId` (its first), plus `collectionIds` when there are several.
- **Virtual collections** (`domain/backlinks.ts` `VIRTUAL_COLLECTIONS`, `virtualCollections`, `Collection.virtual`): a block may list a
  collection that stores nothing: a list field's entries (`$list:<field id>`, `domain/listEntries.ts`, rows from `ListData` made from the
  shared item cache; docs/features.md "A list field's entries in a block"), and on an item page **Backlinks** (docs/features.md): offered in that block's Collection dropdown only (`BlockMenus`, when it has a
  page), resolved by id next to the store's collections (`findCollection`, in `ItemPageBlock` and the page-wide filter's scope).
  Its rows come from `useBacklinkData` (the items linking to the page's item, current from the change feed) instead of the shared item
  cache or a remote source, then go through `applyQuery` like any collection's items, so every block type, filter, sort, group and
  component (`$items`) works. Read-only through the same guard as remote collections (`isReadOnly` in `useItemActions`: rows open
  and sort only); a row opens the linking item (`itemPath`: table title, card, map dot, `ItemActions.open`).
- **And / Or** (`app/src/domain/filterTree.ts`): each rule says how it joins what comes before it
  (`FilterRule.join`: absent = And, narrowing; "or" lets more items in), read in order without precedence
  (`A or B and C` = `(A or B) and C`); the first rule of a filter building on nothing shows "Where". A
  block always builds on its view's filter (on an item page, the page-wide one): its rules come after it
  (`ViewQuery.inherited`, `blockQuery`), so its And rules tighten the view's filter and its Or rules make
  exceptions to it; a block's Filter button is blue while it has rules of its own. A filter's date period
  frames that filter (and-ed with its other rules and what it builds on), so a block's Or can step outside
  the view's period but not its own; in a filter building on another (a block's) the period has its own And / Or
  in front of its line (`DatePeriodFilter` `joins`), and with Or it is or-ed with the filter it builds on, the
  block's other rules following on that: "(view's filter or period) and …". A block's rolling period ("Last 7 days",
  "This week", "Year to date") is counted from the **view's date** (`viewMoment`, `blockPeriod` in domain/datePeriod.ts,
  applied in `BlockView` before the query, a remote source or a chart reads the filters): now, kept inside the view's
  (dashboard's, page's) period: its last day (minute) once that period is over (the view stepped back with ‹ ›), its first
  while it is to come; with no period, or one holding now, it is now, so an unstepped view shows what it always did. Its
  days are then worked out as if that date were now, and it joins the view's filter as its And / Or says (a daily
  dashboard's 7-day sparkline: Or, the view's day or the block's week, steps with the day). "Counted from" in the block's
  period: The view's date (default, nothing stored), Today (`@$now`: counted from now) or, on an item page, the page's
  item's date. Its ‹ › still step it from there (the week before the view's). A rule without its value yet, or on a missing field, takes no part
  (`waitsForValue`), so a half-written Or never lets everything through. The result is one condition tree
  (`filterTree`), checked locally (`filterOf`) and sent as is to remote sources (`sourceQuery`,
  `SourceCondition`), so every connector filters the same way; a new item is preset only from rules every
  listed item meets (`requiredRules`).
- **Filter panel layout** (`QueryEditor`, `DatePeriodFilter`, `views/JoinSelect.tsx`): every group of a filter, the date period
  and each rule (`.filter-group`), starts with its top row (a block's filter is headed "Block filters combine with view filters",
  page / dashboard filters elsewhere, and its groups always show their And / Or, `builds`, view filter or not): how it joins what is before it, And / Or as an inline choice with
  no box (`JoinSelect`; the date period's in a block's filter, also before a period is set (kept in the panel, stored with the period), a rule's always but for a view's first), else "During"
  (the date) or "Where" (the first rule), at the left; its buttons (pin while the filter bar is shown, × / remove) at the far
  right. Then what is edited in it: the date's Hour … Range switcher, its period in short at the left as the filter bar says
  it ("This week", "Last 7 days", "October 2026"; whole, with its days, in the tooltip) with ‹ › >| at the far right, the
  field it goes by across two of the rules' three columns and Which ("This week", named as it is: "Last week" once stepped) in the third; a rule's field,
  condition and value in three equal columns. Groups are a step further apart than their rows. On a phone a rule's field
  has its row, condition and value beside each other below it, and the date's field and Which are stacked. A rolling period (counted from now:
  "This week", "Last 7 days") has Carbon's Activity icon before its words, here and on the filter bar (`RollingMark`, its
  tooltip "Updates automatically"; no button look). **Sort and group** (the same layout): each sort level a group, "Sort
  by" / "Then by" and its trash, then its field across two columns and its direction in the third; then "Group by" (a
  date's part inline after it, "Group by month ▾"; its trash: No grouping), its field across two columns and the group
  order in the third (only with a grouping); "Add sort level" as wide as the field column; the default panel width (28rem: the direction or order in an 11rem column). "Add filter" is one
  column wide, what goes beside it (a block's "Show [100] items at a time") at the far right of its row; on a phone it is
  the panel's width with that below it.
- **Date period** (`app/src/domain/datePeriod.ts`, `views/DatePeriodFilter.tsx`): the top of every
  filter panel (no heading above it: the panel's button says "Filter"). A content switcher (Hour, Day, Week, Month,
  Year, Range) picks the kind; the line shows the period ("Any date" while there is none), a blue "Rolling"
  tag while it moves on with time, "by <field>" (the first date or date & time field, none: Updated; Created and
  Updated can be picked) and, once a period is set, ‹ › (the one before / after: a rolling one stays rolling, `week-1`
  "Last week"; a chosen one by its length; the last n by n, still rolling: `day-6..day+0` → `day-13..day-7`, "7 days up
  to 7 days ago"; off only for a so far), the >| button (the current one) and × (any date). "Which" says which
  one of its kind: counted from now (`hour+0`, `week+0`, `month-1`: `resolveRange` works it out when the filter runs,
  so a saved "this week" stays this week), so far for a week, month or year (`year+0..day+0`, "Year to date"), the last
  n up to now with n beside it (`day-6..day+0` the last 7 days, `hour-23..hour+0`, `month-11..month+0` the last 12
  months, this one included; an hour also offers the last n minutes, `minute-29..minute+0`), or a chosen one (its days
  fixed, `yyyy-mm-dd..yyyy-mm-dd`, both included: its day, hour (00:00 … 23:00), a day of its week, month or year beside
  it; the years run from a century back to now). Range is two chosen days. Switching kind keeps the Which (a chosen
  month becomes the chosen week of its first day; the last n starts at the kind's own n: 24 hours, 7 days, 4 weeks, 12
  months, 3 years). It is stored as the filter's first `between` rule, which the rule list leaves out (a date & time by
  its local day; in an hour or a range of minutes by its local minute, `yyyy-mm-ddTHH:MM..yyyy-mm-ddTHH:MM` with an
  hour `…T14:00..…T14:59`, a date there by its day). On an item page a rolling period can be counted from the page's
  item's date instead ("Counted from": the page's date (a block's: the page filter's, see above; the page's own filter: Today) or "This measurement's Date"; stored as the value then
  `@$item.<field>`, `anchoredValue` in domain/datePeriod.ts, worked out for each page's item by `resolvePageValues`;
  elsewhere, or for an item without that date, it matches nothing). A period that ends now ("Last 2 months", "Last 7 days", a year to date) then ends at that date or time (`resolveAnchored`: with a time, the period is in minutes), not at the end of its month, so a historical weigh-in's page counts only what came up to it; "This month" alone stays the whole month. `between` isn't in the operator menus
  (`operatorsFor`), but the API can set it.
- **Filter bar** (View settings → "Show filter bar", `CollectionView.filterBar`, `views/FilterBar.tsx`): a bar just below the
  view tab strip with the view filter's date period without opening the panel. At the LEFT the period as a status line of
  plain text, the same at every width: how it is counted ("This week", "Last 7 days", "7 weeks ago", "Year to date"), else
  the first words of its days ("Today", "October 2026", "Week 43", a range "4 Oct – 13 Oct 2026"), none yet "Any date"; the
  panel's whole period line with the days ("This week - Week 44 - 25 Oct – 31 Oct 2026") is its tooltip. At the RIGHT,
  touching at the 32px pitch and ending where the toolbar's icon buttons end, from left to right ‹ › (step as the panel's
  do: a rolling one stays rolling, a chosen one by its kind, a range by its length, the last n by n, off for a so far), the
  "most recent" button (>|: this hour / today / this week / month / year as a rolling `kind+0`, whatever the period was; off
  for a range or no period) and the view's Filter button (it leaves the toolbar for the bar while the bar is shown; same
  states: grey while open, blue while rules are in effect, same panel). The bar has no kind control: the kind, "by
  <field>", Which, × and Range are all in the panel (its switcher is one click away). The pure steps are `periodState`,
  `stepValue`, `latestValue`, `withPeriod` (domain/datePeriod.ts), shared with `DatePeriodFilter`. Every change is an
  edit of the view's filter (`view.filters`): the tab gets its * and Save appears, which is how the view shows it deviates
  from its saved period; all blocks follow. The setting itself is stored with the view right away (like arranging blocks;
  no *), as `filterBar: true` in the view's config JSON (absent = off; an optional key). One row down to 320 px, no
  horizontal scroll: the line takes the room that is left (ellipsized, whole in the tooltip), the buttons never
  shrink or move while stepping. **Rules on the bar**: while the bar is shown, each rule in the view's filter panel that
  takes a value has a pin ("Show on filter bar", `FilterRule.onBar: true`, saved with the view's filter like any edit of
  it); each such rule shows on the bar: its words ("Genre is", "Pages below": field and comparison, changed only in the
  panel) and its value (`RuleValue`, the panel's own value box). While they all fit they follow the period on its line,
  each with a 10rem box; when they don't (FilterBar measures the texts against the bar's width, again on every resize)
  they all go below the line, in a grid of as many columns as fit (one on a phone), every rule's words as wide as the
  longest (`--bar-words`, at most 40% of a column, then ellipsized) and its value filling the rest of its column, so
  the boxes line up down the columns. Below a filter bar the first row of blocks has its top line too (as between two rows: `.view-page:has(> .filter-bar)`). **The period's pin**: the filter panel's period has a pin too (beside its ×, above the rules' pins) while the bar is
  shown: off, the bar leaves out the period's words and ‹ › >| (`filterBarPeriod: false` on the view or dashboard
  view, stored right away like "Show filter bar"; absent = on), leaving the rules and the Filter button at the right.
  Then, with the rules below the line (they didn't fit on it: `onBelow`), the bar is their grid alone and the Filter
  button stays in the toolbar (held while a panel is open, `panels.hold`); what fits counts the Filter button
  either way, so its moving never changes it. A rule whose comparison takes no
  value ("is empty") or whose field is gone shows no row. Switching the setting while a panel (View settings) is open moves
  the Filter button only when it closes (`panels.hold`), so the buttons after it don't jump under the open panel; the
  bar itself shows at once.
- **A rule's value box** (`views/RuleValue.tsx`, the filter panel's and the filter bar's): where the rule compares with a value
  (`offersValues` in domain/query.ts) only where picking a value means just that value: is / is not of text and numbers (an AI field as its output, `valueKind`),
  includes / does not include of a list of text, a checklist or a list of numbers (contains, any part, and below / above,
  a threshold, are typed; item fields pick from items already) it is a Carbon
  ComboBox offering the field's existing values, most common first (no counts shown), any other text typed
  as well (custom values allowed; code with {{ }} is always plain text). On the filter bar on a touch screen (`(hover: none)`,
  `pickOnly`) it is a Carbon Dropdown instead: "Any" (no value) and the same values, picked, so tapping it brings up no
  keyboard; another value is typed in the filter panel (and then listed in the bar's menu too). A native collection's from its items in the
  cache (this space's; `valueOptions`, a list's each entry, as grouping makes them); a remote one's from its source, one
  grouped query (`groupBy` the column, `counts`, `limit: 1`: the groups, at most `MAX_SOURCE_GROUPS`) asked once a session
  per source and column, not for a column the source can't group (text-only); none for Backlinks, a list's entries or
  several collections merged. None either when the values hardly repeat (more than 20 and more than half the items with
  a value: titles, notes; `chosenOptions`) or there are more than `MAX_VALUE_OPTIONS`: then a plain input. Numbers are
  compared in words: is, is not, below, above. **Lists of text and checklists** (and their remote columns): contains /
  does not contain look in each entry alone, never across two ("p,b" is in no entry of aap, boot; a MySQL SET's members
  hold no commas), and includes / does not include (operators `is` / `isNot`, as a list of numbers' or items') take a
  whole entry, whatever its case (Postgres `unnest`, MySQL `FIND_IN_SET`, the memory connector).
- **Limit** (a block's Filter panel, beside Add filter: "Show [100] items at a time"; `ViewBlock.limit`, saved with the
  view): how many items it shows at first and each "Show more" adds; empty is all. Unset it is 100, or all for a block
  that needs every item (a chart: `BlockUses.all`; `blockLimit`). A remote collection is asked that many rows a page
  (all: every page, one after the other). The Filter button is blue while a Limit is set.
  **Loading**: no progress bar: while a block's rows are on their way (a remote source's, a merged block's remote parts) a
  turning sync icon follows its name in the header (`.block-syncing`, Carbon's Renew; "Loading rows: n of m" in its tooltip;
  nothing to stop). Whatever the block showed stays until what replaces it is done (`useHeld` in `useRemoteResult` /
  `useMergedResult`: a changed filter, sort or search, "Read again", every row of a chart), then is swapped in at once; a block
  whose items aren't in yet (another collection chosen) keeps its last drawing likewise (`BlockView` `lastView`). Only a
  first load shows rows as they come (at most once a second).
- **Dashboard filter** (a dashboard view's Filter, `pages/DashboardPage.tsx`): like a collection view's (the same panel, the filter bar
  with "Show filter bar", default off; unsaved until Save changes), edited over the fields of all the view's blocks' collections
  (`dashboardScope` in `domain/dashboards.ts`: `pageFilterScope` with the filter-only field "Date", `$date`, first, so the bar's period
  goes by it). Every block gets it whole and takes what applies (`dashboardFiltersFor`, in `BlockView` for `place="dashboard"`): a rule on
  Date as the same rule on its own first date or date & time field (none: dropped), a rule on a field only where that field's collection
  is listed (a block of several: on the column showing it), Created / Updated on native ones. Unlike the page-wide filter it applies with
  any number of blocks; a block's own filter builds on it like on a view's.
- **Page-wide filter** (item pages): with more than one block listing items (`uses.query`), the views bar gets "Filter all blocks" (beside Page layout, the item view's settings, as a collection page has its view's filter and View settings there; the page header keeps what is about the item: Show all fields, bookmark, Details, delete), the collection views' filter panel (`QueryEditor`, date period included) over the fields of all those collections (`pageFilterScope`; a name several share gets its collection behind it; remote collections included: a remote block hands the rules to its source like its own filter, `sourceQuery`, connector-neutral, so a block of a remote table can show this month's rows). It is `ItemLayout.filters`, unsaved until Save changes like a block's filter. Like a view's filter, each block builds on it (And / Or above): a block takes the rules on its collection's fields and, if native, the pseudo fields (`pageFiltersFor`) and ignores the rest. With one block, or none, it doesn't apply.
- **Block types** (`app/src/views/`): a `BlockTypeDefinition` (kind, label, icon, default options,
  `normalizeOptions` for stored configs, `uses` = which common menus apply (filter/sort,
  fields with labels / hide empty), the `View` component, optional `OptionsEditor` in
  the block's "Block settings" menu (gear icon), below "Show as") registered in `BLOCK_TYPES` (`app/src/views/index.ts`). What
  every type shares (filter, sort and group, fields) is the block's, never in options, so
  it carries over when the type is switched. The types: `table` (title column links to the item; string,
  number, date(time) and item cells edit in place via the shared `ui/FieldEditor` (the view’s "Fields are editable" in View settings, `ViewState.editable`, a view change like its filter; an item view’s own for blocks on item pages; it also gives the add row; checkboxes toggle either way, in every block type); the last row is empty but for a "+" in the title column, which turns it into an add row
  with inputs per editable column (text aligned with the column); header sorting; grouping = one table per
  group in a collapsible Carbon Accordion (Block settings' "Show empty groups", `TableOptions.emptyGroups`: also the groups
  without items, to add to, such as a to-do list's "Not checked" when all are checked: `withEmptyGroups` in `domain/query.ts`,
  every group the kind can make, `allGroups`, and every group of the collection's unfiltered items; not for a remote
  collection); the add row's Save and Close have room in the actions column whatever the other rows' buttons; columns as wide as their content on one line while
  there's room, the actions column widened by `FillTable` so the table spans the pane; an editing
  cell overlays its input on the invisibly kept value so the column never resizes; columns are
  selectable per view, the title column too (rows then get an open button); the Fields popover
  offers each shown field's name toggle (tag icon, as on item pages: `FieldLayout.hiddenLabels` in the block's layout, JSON
  in the view's config, so it syncs like the other layout options and older devices ignore it): a hidden name leaves
  the header visually (kept for screen readers and the sort button, whose icon then stands where the column's content starts) and the column sizes to its content, e.g. a checkbox;
  cell padding is defined once (`--table-cell-pad` on `.items-table`, spacing-04: columns are 1.5rem apart, not Carbon's 2rem; the first column's start and the last cell's end keep 1rem); each cell publishes `--cell-pad-start` / `--cell-pad-end`, from which cell editors, the add row, the wrapped-text editor and the header's sort button take their text inset, so text never moves when editing starts; an editor covers exactly its own cell (no spilling over neighbours or the row's buttons);
  rows have Edit and Delete only, no Duplicate (it saves width; a table row has no overflow menu, so
  `ItemActions.duplicate` stays for other callers); a table looks the
  same at every width: one too wide for its pane (a phone, a narrow tiled pane) scrolls sideways,
  all its columns together (none is pinned), a fade at an edge with more beyond it; while the pane scrolls down its
  header row stays in view a margin below the pane's top (`--table-head-gap`, covered by the page's background once
  it moved) until just above the table's last row, so a whole row always shows below it (moved down, as sticky can't reach past the
  sideways scroller: by a CSS scroll-driven animation in step with the scroll where the browser has them, Chrome and
  Safari 26, `data-head-follow`, in effect only while the pane is scrolled: its cells are layers of their own; else by `FillTable` on each scroll, a frame behind); `FillTable`, also the
  tables of the app's own pages; an image column is as wide as its widest image shown at the row's height, from square to
  3:1 (at most 6rem, or 1.5 times a taller Image height), its images on its left edge: shapes noted as thumbnails load
  (`ui/images.tsx` `imageShape`, kept for the session), `domain/imageColumns.ts`; the first time, the table stays hidden
  until the shapes of the images it shows are known, at most a second, so it is laid out once) and `cards` (show title, fields, cover = an image or a markdown field rendered in its place, card width (slider: the column count whose width comes closest), cover shape:
  a fixed ratio (image shown whole, the rest filled with its average colour) or the images'
  average ratio (filled, cropped); with no title and no fields a card is just its cover; a card looks
  the same at every width (labels beside values, a label wrapping when the card is very narrow);
  "Cover beside the text" puts the cover at the card's left instead of on top, at every width (a
  list row where one card fills the row)),
  `component` (`views/ComponentBlock.tsx`),
  `linked` (`views/LinkedBlock.tsx`, `domain/linkedBlocks.ts`: another block shown as it is set up where it is; docs/features.md
  "Linked blocks"),
  `map` (`views/MapView.tsx`: the items as dots on a vector map, MapLibre GL with OpenFreeMap's styles and tiles, the
  one thing the app loads from elsewhere; MapLibre is loaded on demand, `views/mapLibre.ts`, its worker bundled. An
  item's place is read from its fields, `domain/geo.ts`: Location is a text field or a component / AI field giving text with both
  coordinates, "52.37, 4.89", "geo:52.37,4.89" or a map link with "@lat,lon" / "q=lat,lon", or a number field (or a
  component / AI field whose Output is Number) with the latitude, then Longitude a second such field; a first guess by field name. The block's grouping colours
  the dots as a chart colours its series: Carbon Charts' palette for that many groups (1 to 5, else 14; its own
  `--cds-charts-…` tokens for the theme, its stylesheet loaded with MapLibre: `chartPalette`), with a legend and how
  many items have no place; ungrouped they are a one-series chart's colour. Dots and route lines are drawn as a
  lollipop chart's: a 4px dot in its colour at 30% with a 1.5px outline, filled when hovered, on a disc of the
  page's background (a line stops at its edge); 1px lines. Hovering a dot shows (unless the block's Fields chooses none: then no tooltip, and a tap opens
  the item at once) Carbon Charts' own tooltip, as a chart's: the item's title (bold, a
  link, with its dot's colour bar) and a row per field of the block (name and value as text, `fieldText`), at most
  270px wide, rows ellipsized; beside the dot (right, else left), past the map's box but inside the pane; the pointer can move onto it (it hides `HIDE_DELAY` after leaving
  both); clicking a dot opens the item (`openModeOf`); on touch screens the first tap shows it and its title opens it. The
  map fits the dots when which items are shown changes, not when one is edited. Zoom buttons are Carbon icon
  buttons, and "Show all" only with more than one place; the wheel zooms and one finger moves the map (no
  cooperative gestures), and there is no attribution box. Route joins the dots in the block's order with a line, one
  per group in its colour (`routeJson`). The style is one for all maps (Settings → Display, `app/settings.ts`, docs/sync.md:
  synced settings). Block settings: Location, Longitude, Route, Hide legend (no row of the groups' colours under the map, `hideLegend`) and Height (see below)),
  and
  `chart` (`views/ChartBlock.tsx`: settings and view; `domain/chart.ts`: the values, pure; `views/chartSpec.ts`: Carbon
  Charts' component, data and options for them; `views/ChartCanvas.tsx`: Carbon Charts itself, a lazily loaded chunk with
  d3, so the app doesn't load it until a chart is shown). The block's filter and sort pick its items; everything else is the
  chart's own (`ChartOptions`, all in Block settings, stored right away), so its grouping (Sort and group) isn't used. The
  settings are a Chart select (15 types in sections: Compare and over time: Bar, Line, Area, Radar; Parts of a whole: Pie,
  Meter, Treemap, Word cloud; One value: Gauge, Stat; Spread: Histogram, Box plot, Scatter, Heatmap; Regions: Choropleth) and an accordion whose
  sections are fixed per type (Data, Series, Value, Total, Display, Axes, Thresholds, Values and legend, Size), all closed
  when the settings open; a setting
  that doesn't apply because of another one is disabled with the reason under it, never hidden, and a setting depends only
  on those above it. Switching type keeps every setting (`switchKind`: a gauge narrows a full-width chart, a scatter
  places each item, a radar or parts from fields with none chosen take the series' fields). Series, and the
  number fields of parts or spokes (listed under their multi-select, in the order drawn), are reordered like other lists (`ui/useReorder.tsx`: drag a row's handle, or arrow keys on it; Delete removes the selected).
  - **Of** (on an item page, for a block of the page's own collection): these items, or this item alone (`scope: "page"`,
    `chartItems`: then the block has no filter), e.g. a pie of this person's fat, muscle and bone mass.
  - **X axis** (`ChartX`): nothing (one category of all items), a field's values (any field grouping could use: its
    groups by value either way or the largest first; a date's merged into steps: minute and hour (of a date & time, local),
    day, week (Sunday to Saturday), month, year, or automatic by how far the dates spread (a date & time within three
    hours in minutes, within three days in hours: `autoTimeStep`); a line or area gets every step from the first to the
    last; "No value" when asked ("Show items without a value", only offered where it does something: not for a line of
    dates, where it has no place, unless the chart is split, whose "No value" series it also adds); the largest n, the rest "Other"), or each item, at its value of a date or number field (a point per
    measurement, on a time or number axis) or without one by its title in the block's order. A radar's shapes, a box
    plot's boxes, a heatmap's columns and parts from categories are the X axis too.
  - **Series** (bar, line, area): any number (`ChartSeries`), each a count or the sum / average / minimum / maximum / first
    / last value of a number field (number fields and AI or component fields giving numbers, then checkboxes, `numberFields`: a checkbox counts 1 when
    checked and 0 when not, `chartNumber`, so its sum is how many are checked and its average the share; also a checklist's
    Done in a block of its entries; not as an axis), with a
    label, drawn as bars, lollipops, a line, an area or dots (the chart's own style, the type's: Bar bars, …, is stored as
    none, so it follows the type), on the left or right axis, and
    shown as its values, a running total, the change from the step before or a moving average (`transformValues`). Split
    by (a field) splits every series ("Pages · Novel" with several; at most 12, the rest "Other"). One style on one axis
    is Carbon's own chart; mixed styles or a right axis are its combo chart (`comboChartTypes` per style). With two axes, Carbon fits and filters every value axis by all the rows' values under its `mapsTo`, whatever its
    `correspondingDatasets`: so the right axis' series carry their value as `valueRight` (the left's `value`), each axis
    is given its own series' extremes (or its min and max) as its `domain`, and every row also carries the other axis' key
    at that axis' lower end (else Carbon drops the rows without it or outside its domain: a series would vanish). Bars and areas
    side by side, stacked or as shares of 100%; horizontal when every series is bars on the left axis; lines smooth,
    straight or in steps, with or without dots; missing values (an average of no items) joined over or, "Leave a gap", a break in a line or unstacked area
    (Carbon breaks where a value is empty; a count or sum of none is 0, not missing); compact (a sparkline: no axes, legend or grid). A scatter's series are its Y fields, its X a number or
    date field, Size makes bubbles and Split by colours the dots; clicking a dot opens its item.
  - **Parts of a whole** (pie or donut, meter, treemap, word cloud; `partsOf`): the X axis's categories (by the first
    series' value), number fields (each made into one by its aggregate: fat, muscle and bone mass) or one value, against
    a Total (a pie or meter; a treemap and a word cloud draw their parts alone): the sum of the parts, a number or a field (made into one like the value). A total larger than the parts
    adds a "Remaining" slice; a meter shows it as its empty part (Carbon's proportional meter); a meter's label row above the bar (its name and total) is Carbon's `meter.showLabels`, off by the "Show the label above the meter" checkbox (`showLabel`); one value on a meter is a
    bar of its share. A gauge measures its value against its total likewise (none: the value is a %), shows its % (Carbon's
    gauge: no unit, the decimals as set), and the increase or decrease from a comparison value (any value, and "Previous
    value" after the Last value, or a number; Carbon's delta arrow). A stat (`StatView`, like Grafana's stat panel, made
    of Carbon parts; Carbon Charts has none): centred: the value's name (unless "Show the name above the number" is off), the number (heading-06, its unit a step smaller), the
    change from what it is compared with beside it as a Carbon tag with an up or down arrow ("Compared with the
    average (79.2 kg)" below), as a % or the difference ("Change
    shown as"), green or red by which way is better ("Better": higher, lower, neither: grey), and a sparkline across the block below (4rem, as a compact chart; full width by default, Width narrows it). Its Height and Aspect ratio apply as to any chart (10rem when a chart is turned into a stat): the number centred in what the sparkline leaves, the sparkline growing with the height (40% of it, 4 to 16rem); never less tall than its text and a 4rem sparkline (StatView sets that as its least height, and as `data-row-min`: a row side by side, where it counts and fills like a chart, is never less tall). A meter keeps Carbon's own fixed height: the value along its X axis ("Sparkline along") as Carbon's compact area
    or line chart (`chartSpec` of a stat is it; in its tag's colour, Carbon's `color.scale`: support-success,
    support-error, grey for neither), or none (`statOf`, `baselineOf` in domain/chart.ts). Along a date field, "Value of" "The current step"
    (`valueScope: "step"`) makes the number of only the items in the step now falls in (today with Day steps, this week, this hour, …:
    `currentStepItems`, by each date category's `at`..`end`), none there: no number (not the day before's last value). When the block's filters keep the X axis's date field to a period
    that ended before now (a dashboard's period moved back to last week), it is that period's last step instead (`stepMoment`, from the
    `between` rules every item meets; `BlockProps.query` gives a block its filters), again empty when nothing is in it; the sparkline and
    what it is compared with still take all the items. For a daily dashboard whose filter is a week wide to feed the sparkline. (Worked out
    when the block renders: like a date filter, an open page doesn't roll over at midnight on its own.)
  - **Spread**: a histogram's field (a number or a date: dates on a time axis), bins and Split by; a box plot's field (a
    box per X category); a heatmap's columns (the X axis) × rows (Split by), or with a date X axis and not split a
    calendar (weeks × weekdays; empty cells left undrawn).
  - **Regions** (choropleth: Carbon's `ChoroplethChart`; `domain/regions.ts`, `regionValues` in domain/chart.ts,
    `views/regionMaps.ts`): a map's regions coloured by the value (the first series, Value section). Data: Regions, the map
    (`ChartOptions.regions`: an amCharts geodata map by name, @amcharts/amcharts5-geodata, its LICENSE in `app/src/geodata`):
    the countries of the world, a continent or an area (World, Africa, Asia, Europe, North and South America, Oceania, Central
    America, Caribbean, Latin America, Middle East: `BUNDLED_MAPS`, bundled in `app/src/geodata`, each a chunk loaded when shown) or a country's regions
    (244 maps of 213 countries and territories, `app/src/geodata/maps.json`, grouped by continent: "Netherlands" its provinces, "France ·
    Departments"), downloaded from unpkg (jsDelivr refuses a package this large) at a pinned version (`GEODATA_VERSION`) when chosen and stored as a file
    (`regions.file`, `files/<id>`: the same bytes on every device, so one file; synced like an image, kept while a block
    names it: docs/data-model.md, block_file_uses; "Downloading the map…" under the select meanwhile, the map shown until it's done;
    offline it says so); and Regions from, the field whose values are the regions (a category per value, as the X axis's).
    Display: Colour (`ChartOptions.scaleColor`: Carbon's first five series colours, purple by default), whose shades Carbon is given
    (`color.gradient.colors`, `scaleShades` in chartSpec.ts): its own scale without white (from 10 to 100), so a region with
    little is its palest shade rather than white (on a dark theme from 100 to 20); Max (`scaleMax`, none by default): when a
    value is above it, the values above are drawn as it (the darkest shade; Carbon fits its scale and legend to the values,
    it takes no domain for a choropleth's fill) and the tooltip shows a region's own value, so one large value doesn't leave the rest of the map pale.
    The Values section's Unit and Decimals apply to the tooltip and the legend's numbers (Carbon's `locale.number`). Not offered,
    as Carbon's choropleth ignores them: a Label (its colour legend takes a title from a heatmap's options only) and the
    legend's position (always below; Legend is Shown or Hidden). A value is a region when it is its code (`id`: "NL", "NL-DR") or its name (`name`), the two properties every amCharts map has
    (an English name is in a few maps only, under several keys: not used), ignoring case,
    accents and punctuation ("noord holland" is Noord-Holland, "Fryslan" Fryslân), a code first (`regionFinder`); two
    values of one region ("NL", "Netherlands") are one. A region without items is striped (Carbon's missing data); the
    values that are no region are listed under the map unless "Show values not on the map" (Display, `showUnmatched`) is unticked ("Not on the map: Atlantis (1)", ellipsized, the whole list in its
    title). "Show regions" (Data, under Regions from) opens the map's regions (`views/RegionsDialog.tsx`, a small dialog:
    a long name, a code and a number don't fit an xs one): every region's name, its code and how many of the
    block's items are in it (`RegionValues.matches`; the Block settings get the block's result for it,
    `BlockOptionsProps.result`), searchable, "Only regions without a value", and the values that are no region above; "Export to CSV" saves the rows shown
    (Region, Code, Items; `toCsv`: RFC 4180, UTF-8 with a byte-order mark; `platform/download.ts`). The whole map is shown, whichever regions have values: Carbon fits its projection to the regions with a value
    only (and no data can change that: it reads 0 and empty alike as missing), so after every render the regions are drawn
    again fitted to the whole map (`frameWholeMap` in ChartCanvas: the size Carbon fitted to, `width.baseVal`, each path's
    bound feature), centred on its own longitudes (`centreOf`: opposite the widest gap, so a map across 180°, the Aleutians,
    Fiji, is drawn whole; a world on 0°); the world as Natural Earth, the rest Mercator. Its tooltip is a region's name and value. Carbon's quirks it works round
    (ChartCanvas): the map must be TopoJSON with the regions in `objects.countries` named by `properties.NAME` (made of the
    GeoJSON, `topojson-server`, named by the regions' unique keys: `prepare`), and it works the values out once and writes them
    onto the map's geometries, so new data is a new chart, each on its own copy of the geometries (`copyOfMap`); the
    TopoJSON stays out of the spec (`ChartCanvas`'s `geoData`; `ChartSpec.map` and `format` name the map).
  - **Axes**: the X axis's title; the left and (while a series uses it) right axis' title, min, max and logarithmic scale.
    Without a min, bars and stacked areas start at 0 and lines, areas and dots fit their values (`includeZero: false`, `FIT`
    in chartSpec.ts), so a weight from 80 to 70 shows its trend.
  - **Thresholds**: info, target, warning and danger levels (`THRESHOLD_STATUSES`: blue, green, yellow, red lines;
    a gauge or meter takes Carbon's statuses only, a target as its success, and doesn't offer info); lines on a bar, line or area chart's left axis, a gauge's status (Carbon colours
    only its delta arrow with it: offered only while it compares with something) and a meter's status ranges (there a % of the total or values: `thresholdPercent`, `statusOf`, `statusRanges`).
  - **Values and legend**: a unit and decimals for axes and tooltips, decimals for a gauge (`formatValue`); the legend automatic (with
    more than one series or part), shown or hidden, and where.
  - **Size**: Height (see below) and Width (a slider, 8 to 99rem, its last stop labelled "Full width": no maximum, the block fills its pane, wide or
    narrow; stored as the number of rem or `"full"`, the default; the definition is `CHART_WIDTH` and `widthToStop` / `widthFromStop` /
    `normalizeWidth` in `domain/chart.ts`, and a stored 100 or more, e.g. the former maximum 120, reads as Full width; a gauge as wide
    as a pane is mostly empty, so switching to one makes a full-width chart 24rem).
  A setting still to choose (a field, three spokes) or nothing to chart says so instead of an empty chart. The chart follows
  the theme (`white` / `g100`); Carbon's toolbar is off. A remote collection's chart loads all its rows for the active filters (`useRemoteResult` with `uses.all`: pages of `MAX_SOURCE_PAGE` (10,000) rows one after the other, a loading bar of the rows in against the source's total; its "×" stops it, the chart then shows the rows in and "Load all rows" goes on).
  A chart, a map and a component block showing HTML have the same Height setting (`BLOCK_HEIGHT` and
  `normalizeBlockHeight` in `domain/views.ts`, the slider `views/HeightSlider.tsx`: 4 to 48rem, 24 for a new block;
  a chart's old Small / Medium / Large reads as 16 / 24 / 32) and Aspect ratio beside it (`ASPECT_RATIOS`: none, 2:1,
  16:9, 3:2, 4:3, 1:1, 3:4; 4:3 unless set, `AspectSelect`): the block is as tall as the less of the two, worked out
  in CSS from its own width (`blockHeightCss`: `min(<Height>rem, 100cqi × h / w)`, its box a size container), so a
  desktop-wide block takes its Height and a phone-narrow one keeps its shape. That height is the most the block takes: what fills its box (a
  map, a chart, HTML at 100%) gets it all, what is less tall takes its own height and no empty room is left: a pie,
  donut, gauge or radar narrower than the height is fitted to its drawing (`ChartCanvas`, measured after Carbon
  draws it, again when its width changes), HTML with a height of its own is that tall (it scrolls inside beyond the
  height). The component's own aspect ratio setting is gone (a stored `frameRatio` is kept, unused); a component
  field's HTML that fills its box is 24rem tall. ChartCanvas hands Carbon the same data and options objects while
  nothing in them changed (`useStableSpec`): Carbon redraws on new ones, which hid the tooltip under the pointer. New
  options (or type) are a new Carbon chart (keyed on them): Carbon merges new options into its old ones, so a setting
  taken out (a threshold, an axis's min) stayed drawn until a reload; new data alone is drawn in place.
  `markdown` (`views/MarkdownBlock.tsx`) is a block with its own Markdown text, stored in the block's options: a local static component (GFM whose `{{ }}` sections may use `$now`, nothing about items); it is shown (rendered) and edited (as written) exactly like a Markdown field (same read-only box, `FieldEditor`); "Save as shared component" in its Block settings stores the text as a new shared static component (named like the block) and turns the block into a component block showing it. A component block shows a shared component (`options.componentId`), picked in its Block settings, which also have "Edit component" (its page) and "New component" (named in a dialog, picked, and opened beside the page to be written, `NewBlockComponentModal`): a block's code is never written in a popover. Its own component (`options.local`) was written in Block settings by earlier versions and still shows; its settings then offer only "Save as shared component". "Add block" is a menu (`views/AddBlockButton.tsx`): a block of each type ("New component…" for a component block, as above) and one per shared block or static component. A block type only
  renders a `QueryResult` (and the resolved fields); it never filters or sorts itself. Shared
  cell rendering: `views/cells.tsx`; data for blocks: `useCollectionData`, actions: `useItemActions`.
- **Saved views** (`app/src/domain/views.ts`, table `views`, per space): name + JSON config
  `{ filters, blocks, editable, collapsed, filterBar?, fullWidth? }` (a block's `beside`, `width`, `rowFit`, `rowHeight`: its row,
  docs/features.md "Blocks side by side"; `parseViewConfig`; `fullWidth`: "Full width", absent =
  on for a collection view and a dashboard view, `isFullWidth`; off, the page is wrapped in `.view-page--narrow`, the item
  page's 700px column; an item view's own is on the `ItemView`, absent = off, on = `.item-view--full`; docs/features.md "Full width").
  Every new collection gets an ordinary "All" view (table, all items, sorted by title) in the space it is made in, created
  with the collection in `saveCollection`; it can be renamed (view settings), edited, starred or deleted like
  any other; "+" adds one ("New", then "New 2", …) as a copy of what is shown, unsaved changes
  included (so it is also "save as new view"), and opens View settings with its name selected.
  "+" sits after the last tab. The tab bar's right end holds the view's tools after
  Save, delete, star and bookmark: Search (opens a search bar below the tabs; closes when emptied
  or with Escape on an empty box; the blocks filter once typing pauses 150 ms, an emptied box at once; while it has text, a block listing items with none matching is
  left out, `BlockView`), Filter (the view's; on the filter bar instead while "Show filter bar" is on) and View settings (name, Show filter bar, Full width, Fields are editable, blocks);
  each block's own menus (Filter, Sort and group, Fields, Block settings: name, show as, type options) are in its header. The collection page opens the starred view (`views.is_default`, at most one per collection and space,
  set via `setDefaultView`), else the first, unless the address names one (`?view=`): the shown view is written into the
  tab's address (replacing it, no history step), so back from an item, or a restored tab, shows the view that was shown; a space without stored views shows a virtual "All" table (id `default`; stored when
  changed, renamed or joined by another view), so a collection always has a view and the last can't be
  deleted. Changes are ephemeral: while the shown view differs from
  its saved version, a Save changes to view icon button stands left of the bar's buttons, never in
  the "⋮" menu ("+" saves them as a new view instead); there is no Discard: opening another view drops them. Search is never saved. A shown view without unsaved changes follows its stored settings when they change elsewhere (sync, another pane) instead of turning into "changed".

## Workspace (tabs and tiling)

- `app/src/workspace/layout.ts`: the layout as data (a tree of splits and panes; panes hold tabs, a tab
  holds a route path) with pure operations (open/close/move/split/resize, `restoreWorkspace`).
  `Workspace.tsx` renders it with Carbon tabs; drag a tab onto a pane's edge to split, onto its
  center or tab bar to move it; dividers resize. Layout is remembered per device (localStorage).
- Every tab renders `AppRoutes` (`app/src/app/routes.tsx`) in its own `MemoryRouter`. There is no
  global router: in-app links are plain `href="#/…"` anchors, intercepted per tab (click = this tab,
  Ctrl/Cmd/middle click = new tab); links in the side nav go to the active tab. Code that
  navigates uses `useNavigate()` (this tab) or `useOpenRelated()` (beside / new tab).
- Pages name their tab through `PageHeader` (`current`, else its title). Every breadcrumb starts with Home, its icon
  alone (`#/`), followed by the page's parents as links, each with a slash after it (`⌂ / Collections / Books /`); the
  page itself isn't in it (its title is right below; on a phone, a crumb per line, it took a line). The Home page shows
  just `⌂ /`.
- Opening a related item (item from a list/cards, referenced item) goes through
  `useOpenRelated(path, mode)` with `openModeOf(event)`: plain click = this tab; Ctrl/Cmd click =
  beside (the pane to the right, reused or split off; a new tab on windows < 72rem); middle click =
  new tab. Such links carry `data-own-click`.
- The side nav is a Carbon TreeView (`app/src/app/NavTree.tsx`): Home (`#/`, no children), Bookmarks, Collections (with the
  shown space's native collections below it), Remotes (`#/remotes`, once the server has a remote
  connection or remote collections exist: `useRemotesShown`; the space's remote collections below it),
  Dashboards (`#/dashboards`, with the shown space's dashboards below it, each with its icon)
  and Components. A collection or remote collection whose "Show in the side nav" is off (`Collection.hiddenInNav`,
  `collections.hidden_in_nav`, set in its editor) is left out of the tree, nothing else; bookmarks and dashboards are
  always listed. Branches remember being open per
  device. The space switcher (`ui/SpaceSwitcher.tsx`, always shown) sits in the nav's top row beside the
  menu toggle; its last entry "Manage spaces" opens `#/spaces` (no nav entry).
- There is no header bar. The side nav toggle (filled/outlined panel icon) sits left of the space
  switcher while the nav is shown; while it is hidden it leads the top-left pane's tab strip,
  like "+" ends each strip (on phones: the active pane's). The side nav can be
  collapsed on desktop too (that toggle;
  remembered per device). Docked, it is resizable by dragging the gutter at its edge
  (`--nav-width`, 12–32rem, remembered per device).
- Each tab keeps its own history for its lifetime (outside navigation is pushed into it); mouse
  back/forward buttons, Alt+←/→, the browser-back key and, on touch screens, a swipe in from the
  left / right screen edge (the app's own touch listeners in `Workspace.tsx`) act on the active
  tab. While swiping, a round arrow (`.swipe-hint`) comes out of that edge, at the middle of the screen's height, as far as
  the finger has come (moved directly, no render per move), solid in the inverse colours all the way, stopping halfway
  between the edge and the content, sliding away on release; none when the tab has no page in that direction. Once a
  touch from the edge is clearly sideways, it is no press on the page (`html[data-swiping]`). The browser's own history
  isn't used for this (no iOS-specific history handling). A layer over the page takes back and forward first
  (`ui/backLayers.ts`): while the image lightbox is open, back (any of these) closes it and forward does nothing, so the
  page behind it doesn't change.
- Closing every tab leaves an empty workspace (no tab is reopened automatically); middle click
  on a tab closes it.
- Phones show only the active pane.
- **Bottom bar** (phones held upright: a touch screen at most 30rem wide, `BOTTOM_BAR` in `app/App.tsx`; not a narrow
  window with a mouse, a phone on its side or a tablet): Menu, Back (`WorkspaceActions.back`, as the swipe does), Home and
  Search in reach of the thumb, at the bottom; the menu toggle and Search leave the tab strip then. The tab strip's colour,
  the page fading out above it as below the strip; Carbon's small icon buttons spread across it; 53px high, 66px with the home indicator (iOS),
  the icons midway between the bar's top and the indicator's. While a field is typed in it makes way for the keyboard (styles.css `:has`).
- Pressing a pane makes it active (`Workspace.tsx`), except on an element marked `data-keeps-active-pane`: the strip's Search button (it ends the right-most pane's strip) acts on the pane that was active, so the results open there.
- **Tab width** (`fit` in `PaneView`, `Workspace.tsx`, plus `.ws-pane__tabs` in `styles.css`): a
  tab's natural width is its text plus padding and close button. Cap = min(16rem, 80% of the room
  for tabs), where the room is the `.cds--tabs` box minus the scroll buttons while they show
  (never the tab list's own width: it is only as wide as its tabs, so a lone tab would cap itself).
  When the tabs don't fit, the longest are cut (labels end in "…") to one width, as wide as still
  lets all fit, and shorter tabs keep their whole label until the cut reaches them (each width is set
  from `fit`; flexbox would shrink every tab in proportion). A tab keeps at least its close button and
  6rem of text, so short names ("Locations") are never cut; when even that doesn't fit the list scrolls
  (Carbon's buttons) and the active tab is centred. A label's width is its text's exact width rounded up
  (a Range: Safari rounds `scrollWidth` down, and a fraction short cut "Tasks" to "Ta…"). Recomputed on
  title / active-tab changes, strip resizes (`ResizeObserver`) and font loads (`loadingdone`).
