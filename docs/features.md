# Kubus features

What the app does, feature by feature (read the part you work on).

## Goals

- **User-defined schema.** Users create collections (e.g. Book, Person, Meeting) with arbitrary
  fields, and CRUD both the collections and their items.
- **Field types:** String, Markdown, HTML (source edited in the component code editor, shown in the
  sandboxed `HtmlFrame` like a component's HTML output; drawn inline in tables and card field lines (below); its text in search; the
  frame reports clicks on plain content, which start editing, while links, controls, canvas/svg
  and elements with handlers keep their clicks), Number, Date, Date & time, Checkbox, Image, Item (reference
  to an item of another collection, e.g. Book → Author), List of strings, List of numbers (`number_list`, numbers in the order typed,
  `domain/numberList.ts`; filtered by an entry, sorted by the sum, grouped by each entry), Checklist (items with a
  checkbox, stored as GFM task lines "[x] text", `domain/checklist.ts`; tables show "2/5"),
  List of items (a list's entries on an item page with a faint line between them, `--cds-layer-01`: fainter than the lines
  between fields and blocks; `ui/ListField.tsx`), Component (computed from a component, or with Value "AI prompt" written by a language
  model from the component as a prompt: an AI field, kind `ai`).
- **Checkbox and Checklist fields can show an icon instead of the box** (`fields.toggle_icon`, a
  key of `TOGGLE_ICONS` in `ui/ToggleInput.tsx`: heart, star, flag, bookmark, checkmark, thumbs up,
  faces; outlined when off, filled when on; null = Carbon's checkbox). Every place that toggles
  such a value uses `ToggleInput`, never `Checkbox` directly. Markdown task boxes stay GFM boxes.
  A checked one's text is greyed, and struck through with the field's strike through option
  (`fields.strike_through`, synced): a checklist's checked entries; for a checkbox, "Strike through
  the item when checked" also strikes the item where it is listed (`isStruckThrough`: its title in
  table rows, `cell--struck`, and on cards). Component blocks get the checkbox's value in `$items`
  and show it as their code says.
- **Markdown is strictly GitHub Flavored Markdown, with GitHub's math.** The Milkdown editor (`app/src/ui/MarkdownEditor.tsx`)
  loads only the CommonMark + GFM presets (plus non-syntax utilities: history, clipboard, upload,
  prism, and its own `changes` plugin) and, as the one syntax addition, GitHub's math: `$…$` inline, `$$…$$` as a block and
  a ```` ```math ```` fence (remark-math; `ui/markdownMath.ts` in the editor, which shows a formula's source between its dollar
  signs and makes typed `$x$` / `$$` + space into math, a `$` in text otherwise written escaped, `\$`; `MarkdownView` renders it
  with KaTeX, `ui/mathRender.ts`, loaded the first time a text has math, bundled with its fonts: offline too; a formula
  KaTeX can't read shows its source in the error colour). As on GitHub, two dollars in a line (`$5 and $10`) read as a
  formula unless escaped; typed in the editor they stay dollars. Don't add other syntax plugins (emoji, diagrams,
  frontmatter, Crepe, …), and any future renderer must also be GFM with this math only. Behaviour-only additions are fine: clickable task
  checkboxes, typed `[text](url)` links, link hover popover (open/edit/remove), code coloring
  (refractor common languages), images via button/paste/drop stored as `files/<sha256>` URLs. A Markdown value is data: `{{ }}` in it is plain text, never run (code lives only in components).
- **Collections have a singular and plural name** ("Author" / "Authors"): singular for one item
  ("New Author"), plural for lists, navigation and counts (`countLabel`). The editor (a collection's or a remote
  collection's) has the plural as its title and the singular below it, which follows the plural until it is
  typed in itself (`suggestSingular`).
- **Items are edited in place**: `#/collections/<id>/items/<itemId>` shows every field in the
  user's order; clicking a field turns it into its form input, with no buttons (they would push the
  content down). Enter saves (Ctrl/Cmd+Enter in markdown), clicking outside saves, Escape cancels;
  checkboxes save on toggle; markdown starts editing where it was clicked. View and edit mode must
  keep the same geometry (label spacing, box height, text position) so nothing jumps. The field
  that is the item's title (`labelField`) isn't repeated among the fields: the page title itself
  is its editor (click to edit in place). Which field is the title is the collection's "Title"
  setting (`collections.title_field`, `titleFields` in `domain/model.ts`): one field, a text, number, date or
  date-time one (`TITLE_KINDS`; a number or date shows as `titleText` gives it, `listLabels` reads it alike, and it
  is edited among the fields, not as the page title: `editedTitleField`), none (`"none"`:
  items are called by the collection's name, tables get no title link), or by default the first text
  field with a value. The full form
  (`…/items/new`) is only for creating. Narrow screens show the items list as cards.
- **List pages' tables on a phone** (Collections, Components, Spaces, Bookmarks, Dashboards; not a view's tables): below
  42rem only the name (still its link; Spaces also its icon) and the row's icon buttons show, one line per row;
  every other column is hidden (`ui/listTable.ts`: `LIST_TABLE` on the table, `LIST_MAIN` on the kept column).
- **A tap is always a click** (`platform/tapsAreClicks.ts`): the hover events a touch screen makes up for a tap (iOS: mouseover,
  mouseenter, mousemove) reach nothing in the app. iOS takes a tap as only a hover when that hover shows something new (a
  Carbon tooltip opens on mouseenter): a button or field then needed a second tap, at times. CSS `:hover` reveals are off
  on touch screens already. **Editing Markdown starts with the keyboard up** (`platform/holdKeyboard.ts`): iOS shows its
  keyboard only for a focus in the tap itself, and the Markdown editor takes focus once it has loaded; the tap focuses an
  unseen input, whose keyboard the editor takes over (held until it does, at most 15 s, or until another tap; the editor is
  the first part loaded in the background after the app starts, so a first tap seldom waits for it).
- **Markdown editor**: formatting is typed as Markdown, or set from the **format bar** (`ui/MarkdownToolbar.tsx`; what it
  does: `ui/markdownActions.ts`, no syntax of its own): with a mouse it floats over a selection (once made, not while
  dragging), and over the caret resting (0.7 s) at the edge of styled text; on a touch screen it is a bar on top of the
  on-screen keyboard while the editor has focus and a keyboard is up (placed every frame on the visual viewport's bottom: iOS
  reports its keyboard late; the visual viewport ends where the keyboard, and on iOS 26 its floating ↑ ↓ ✓ bar, begin; its
  surface goes on behind them, solid; the caret kept in the free part of the screen, above the bar: when it moves, the
  text changes or the keyboard's height does (and for a second after), and it is outside that part, its pane is scrolled to put it in the middle; never for
  iOS panning the viewport, and not once the person scrolls, until they type or move the caret; the pane makes room after its content, `--keyboard-bar`), one row scrolling sideways, its buttons never taking focus from the editor (the keyboard stays up; a tap on it is no tap outside
  the field). Its buttons: on a touch screen Undo, Redo, Insert (+: a `/` at the caret) and in a table the Table menu
  first; Bold, Italic, Strikethrough, Code, Formula (each selected while on for what is typed next, or
  for all of the selection), Link (Ctrl / ⌘+K: the link at the caret or over the selection edited, else one added over the
  selection or at the caret, its address as its text), Clear formatting (every style but a link and a formula); then the
  block: Text style (Text, Heading 1–6, the current one marked), Quote, Bulleted list, Numbered list, Checklist (each on /
  off; another kind switches the list), Outdent and Indent in a list. Tooltips name the shortcuts. A button shown and not
  greyed always does what it says where the caret is (its command is asked first): a heading or code made a list becomes
  text in a list, a list item made a heading leaves its list, a list item quoted quotes its list; in code there are no
  styles and no Insert; a `/` block chosen in a table cell goes after the table. Turned off with only a
  caret, a style goes from the whole stretch the caret is in and what is typed next is
  plain; Ctrl / ⌘+B, I, E and Ctrl / ⌘+Alt+X do the same. iOS's own Format menu (Bold, Italic) works as the buttons.
  **Style edges** (`ui/markdownEdges.ts`): at the edge of styled text the caret is inside or outside it, the bar shows
  which: ← and → step across an edge first without moving, arriving from inside it is inside, from outside outside; a
  click or tap at an edge is outside; typing on inside code or a formula goes on in it. No syntax is ever shown.
  **The `/` menu** (`ui/SlashMenu.tsx`): a `/` at a line's start or after a space opens it (not in code, not after `#`, so
  `#/` stays a link, nor inside a word), as does the bar's Insert (+), which writes no `/`; it only inserts, never changes what is there (that is the bar's): on an empty line
  a block in its place, after a line with text a block after it (the space before the `/` goes), an inline thing at the
  caret. Headings 1–3, Quote, the three lists, Table, Code block, Formula block, Divider, Image (a file picked: the phone
  has no paste or drop), Link to page (`#/` and the link picker), Formula, Footnote (its note added at the end, the caret
  in it), Line break, Headings 4–6; each shows the Markdown that types it, filtered as typed (a name starting with it first);
  ↑ ↓ Enter / Tab, Escape (the `/` stays text, as does a space with nothing found).
  **Tables**: a row's and a column's handle (with a mouse Shift: from the selected rows / columns on to it; on a touch
  screen shown for the tapped cell), and on a touch screen also the bar's Table menu, for the caret's cell. Their menus are words: Add row above / below, Add column left / right, Align
  left / center / right (the column; again: none), Split table below (the rows below the selected ones a table of their own, its first
  row its header), Delete row(s) / column(s) (all those selected), Delete table. A new table (the `/` menu) is one column and two rows. Delete or
  Backspace with whole rows or columns selected deletes them; the whole table selected, the table.
  Links are also edited from their hover popover (on a touch screen a tap on a link shows it instead of opening the link; its Open link opens it). Its height follows the content (no inner scrolling, no resize handle).
  Backspace inside a line deletes the character before the caret, styled or not (a style comes off with the bar or its
  shortcut); at a block's start (`unstyleAtCaret`, `ui/markdownKeys.ts`) a heading of any level, a code block or a formula
  block (its lines kept as line breaks, a formula as its source) becomes a paragraph, a paragraph in a quote comes out of it. Down or Right at the end
  of a code or formula block that ends the text adds a paragraph after it to type in. Copy and paste keep every syntax,
  formulas too (also a formula copied from a read-only view, KaTeX's HTML: read back from its TeX source):
  `ui/markdownEditing.test.ts` copies and pastes a text with every syntax. Links have no underline but on hover, as
  everywhere in the app. Not GFM, so not here: `==highlight==` (GitHub doesn't render it either). A table is as wide as the text (editor and view) and looks exactly like a block's table (Carbon's small data table:
  header row 3rem tall in heading-compact-01 as a block's sortable headers, not sortable; 2rem rows, a line under each,
  the same cell padding and type, Carbon's own size also in an item page's larger-type fields; no row hover), its columns sized by their content; a wider one scrolls
  sideways in its box. It is made by typing `|3x2|` and a space (the caret then in its first cell: `caretInText`), by typing
  its header and delimiter rows (`|a|b|`, then `|-|-|` and Enter: `tableFromTypedRows`, `ui/markdownKeys.ts`; before
  that they are text, saved with `\|`), or by pasting GFM table text. A code block's language select shows while hovered and in the block holding the caret (marked
  `md-code-block--active`: focus stays on the editor's root), on a touch screen above its code.
- **Collection editor header is the editor** for the collection's icon (button + popover picker) and name
  (heading-sized input). Its Fields popover (beside them) orders the fields (drag handles, keyboard) and removes
  them (a remote collection's column fields are hidden); the rows below hold each field's name, type and settings only.
  A save that can't go ahead scrolls the first problem into view (a field's component, often far above Save).
- **Collections have an icon** from the full Carbon set (`collections.icon`, an `@carbon/icons-react`
  export name). Each icon module is lazy-loaded (`app/src/ui/collectionIcons.tsx`), and so is the table of their loaders (`ui/iconLoaders.ts`, ~2,700 entries kept out of the main chunk); the picker is a search
  box over a grid of matches. App icon: `app/public/favicon.svg` (isometric cube, three shades of Carbon blue, transparent background),
  rendered to `desktop/icons` with `tauri icon`; the iOS home-screen icon (the PWA's icon-1024 and apple-touch-icon, and the Tauri iOS icons in `desktop/icons/ios`) has its own drawing, `desktop/icons/home-screen.svg`: the cube at 73% with narrower seams (0.7 of the 16-unit grid, as it's drawn large) on Carbon Blue 100 (`#001141`), rendered to every size by `node scripts/render-ios-icons.mjs` (after `tauri icon`, which would overwrite the iOS ones). Display name: Kubus (app identifier `com.kubus.app`; changing it, or the database / pool
  names, the lock or the `kubus.*` storage keys, orphans existing data).
- The Milkdown editor reports changes synchronously (`changes` plugin); don't use Milkdown's
  debounced listener plugin: it loses text typed right before saving.
- **Components** (`#/components`, `app/src/domain/components.ts`, table `components`, field kind
  `component`): Markdown with `{{ … }}` sections of JavaScript over the built-ins `$now` / `$item`
  (the item itself, n8n style) and, in a block, `$items` / `$groups` / `$fields` / `$all` (details in
  the header of `components.ts`). There are no variables: fields are read as `$item.Name`, and any
  other `$name` is an error (`unknownNames`, `codeProblem`). **Code lives only in components**: item
  values (string, number, Markdown, HTML) are data, never run. A component that is only `{{ … }}` yields that raw value
  (numbers sort as numbers); otherwise rendered Markdown (rendered on item pages, plain text in
  tables/cards). Results are computed whenever items are shown (`withComputed`, before queries
  run) and never stored; failing sections show `⚠ message`. One concept on purpose: the same
  components are fields and blocks (see Blocks). The code runs in the app with the
  user's rights (`new Function`). The editor previews the result as you type, with only the choices the code calls
  for: a collection when it reads items, an item for `$item`, a field to group by for `$groups`, the
  fields for `$fields` (`CollectionPreview` in `ComponentEditorPage.tsx`).
  - **Shared or local**: a field either picks a shared component (a row of `components`, by name)
    or has one written in place, a *local* component owned by the field and stored with it: a
    Component / AI field's `fields.code` / `output` / `frame_ratio` (`componentId` null). A
    component block only picks a shared one (its code is written on the component's page, never in
    a popover; "New component" in Block settings or "Add block" names one and opens its page beside);
    a block's own `options.local`, written by earlier versions, still shows and can only be saved as
    shared. A Markdown block's text is local too (static only: `$now`, nothing about items). `fieldComponent` / `blockComponent`
    resolve either. Deleting the place deletes it; nothing else refers to it. Components belong to no space: the
    Components page lists them all, grouped (as the Collections page's "In this space") into "Used in this space" and
    "Not used in this space" (`componentsUsedIn`: a field of a collection shown there, a block of its collection views,
    item views or dashboard tabs, a dashboard without its own tabs there counting the ones it copies; a local one by
    where it is written, `localUsedIn`). The Components page
    lists local ones too (`localComponents`: by where they are used, "Books / Reading time", linked
    to their place; Markdown blocks only when their text has `{{ }}` sections), with "Save as shared
    component" (`PromoteComponentModal`, `ui/promoteLocal.ts`: a shared copy is saved, then the place
    picks it; a Markdown block becomes a component block). The same action sits in the place itself
    (field settings, block settings); "Show" filters the list (all, shared, local). One
    control chooses a field's (`ui/ComponentChoice.tsx`): a dropdown of "Local" plus the shared
    components that fit; Local shows the same editor as a shared component's page
    (`ui/ComponentForm.tsx`: Value (Code / AI prompt), Write with AI, Output, the code with its kind and problems, an
    HTML component's shape), the page adding name, description and the preview around it.
    Editing a shared one asks first (it applies everywhere); a local one doesn't.
  - **AI prompt** (the Value switch, `ui/ValueSourceSwitch.tsx`; `components.ai`, a local field component's AI-ness is its field's kind `ai`): the
    component's rendered text is a prompt; the model's reply is an AI field's value, stored (see AI
    fields). Output is then Text, Number or Markdown (`AI_COMPONENT_OUTPUTS`), and an AI component
    only fits a field (`placeProblem`: not a block, no `$now`). An AI field is a Component field with
    "AI prompt" chosen (`fieldKindList` doesn't offer `ai`; the kind is fixed once saved, like an AI field's
    output). A shared component's Value is fixed while fields use it, its output while AI fields
    use it; changing a shared prompt asks first, naming the fields and how many items are asked
    again. The component editor previews a prompt as it reads for an item ("Sent to the model") and
    "Try" asks the model once (nothing stored); Write with AI isn't offered for a prompt (a model writing
    a prompt for a model is a layer too many).
  - HTML output renders in a sandboxed frame that sizes itself, one component for every place
    (`HtmlFrame` in `ui/ComponentValue.tsx`, which documents flow/fill sizing, `frame_ratio`, the
    `<meta name="frame">` override and the zero-specificity base styles).
  - **In a table cell or a card's field line** HTML (a field or a component's output) is drawn in the page, without
    scripts (`ui/InlineHtml.tsx`): DOMPurify with the policy of `ui/inlineHtmlPolicy.ts` (no scripts, handlers, forms,
    frames or media; addresses only links, `#…`, `files/…` and `data:image/…`; CSS without `@import`, outside `url()`,
    `image-set`), in a shadow root (its `<style>` stays inside; the theme's custom properties and font reach it), cut off at
    the row's height. A frame per cell would be a document each. A card's cover, an item page and a component block keep
    the frame, scripts and all: one HTML component, three ways of showing it.
  - Components see an image field as its src, `files/<sha256>`: Markdown and image outputs (and
    card covers) resolve it to the stored file; HTML frames get each file embedded as a data URL.
  - **Click to edit only what belongs to the place** (field values, Markdown blocks). A component
    field's value is computed, so clicking it does nothing; "Edit component" (code icon in its label
    row, in the "⋮" when its name is hidden) edits its component's code in place
    (`ui/ComponentFieldEditor.tsx`): its own is saved with the field; a shared one asks first, as the
    change applies everywhere the component is used (Change component / Discard changes, which reverts
    / Keep editing, also on × or Escape). A component block's Block settings pick its shared component
    and link to its page.
  - **Kinds** (`componentUses`, `placeProblem`, `componentsFor`): what a component uses makes it a
    *field* component (`$item`: a component field), a *block* component (`$items` / `$groups` /
    `$fields` / `$all`: a block, which then offers filter, sort, fields as its code needs) or a
    *static* one (neither: a block or a Markdown block's text, `"static"` place; not a field, where
    it would be the same for every item). Never both
    (`mixed`): the component editor refuses to save it. Pickers offer only what fits (component
    fields: field components, AI ones only for AI fields; "Add block" and Block settings: block and
    static); one that doesn't fit where it is used (edited since) shows "⚠ … use it as a block /
    field" there, never an empty result. The Components page has a Kind column ("AI field" for those
    asking AI); the editor says the kind under the code as it is typed. A block on an item page gets
    no `$item`: its filter takes the page's item instead.
  - Fields can also be added from every field picker ("Add field": table columns, card fields,
    item page layout; `ui/FieldModal.tsx`, which also edits component fields). They are ordinary
    fields of the collection, shown in the picker's own view; adding asks for confirmation (the field
    belongs to the collection, not the view). The field dialog and the collection editor show the
    same settings (`ui/FieldSettings.tsx`): name and type in the row, what the type brings (target
    and choice filter, a checkbox's icon and strike through, the component) under it, one control
    per line, set in behind a rule as a part of that field.
- **AI fields** (`app/src/domain/ai.ts`, field kind `ai`: a Component field with Value "AI prompt", its prompt
  its own component in `fields.code` or a shared AI component, its value's form in `fields.output`; model plumbing in
  `app/src/app/ai.ts`, `platform/llm.ts`): a field whose value a language model writes per item. The prompt is a
  component (`{{ $item.Artist }}`); only `$item` exists in it (no `$now` or block
  values, and AI fields are left out of `$item`, as a field reading itself or two reading each other never settle).
  The field's value (text, number or Markdown; the output type is fixed once saved) is stored with the item
  (`value_text` / `value_number`) next to a fingerprint of the *rendered* prompt it came from (`value_json`),
  so it syncs and every device agrees. It is stale when today's rendered prompt differs: dependencies need no
  tracking (a prompt reading `$item.Artist` but not `$item.Title` renders the same when only the title changes),
  and `$now`-like input is excluded because it would make everything stale at once. A "layer" around the prompt
  tells the model the collection, the field and the value's shape, and makes the reply fit (`parseAiReply`: a number
  is read out, text goes on one line, a fence around Markdown is dropped; a reply that doesn't fit is an error, never
  stored; when it can't tell, text and Markdown are told to answer "Unknown" (that is the value), a number to stay empty).
  Stale values are found in two places and offered to `AiService` (`app/ai.ts`): by what shows items
  (`useAiFill` in `useCollectionData` and the item page; these go first, and a prompt that can't be made shows its
  reason in place of the value) and by the **backfill** (`app/aiBackfill.ts`, run by `AiBackfillRunner`: every item
  of every collection with an AI field, in every space, shown or not, a few seconds after the app opens and when the
  collections, components, spaces or model change, and at a collection when its items change, but not for a value the
  app generated itself): so a field added to a collection that already has items fills in by itself and can be sorted
  on. Requests are rate limited: 3 at once and one starting every 1.5 s (40 a minute), a 429 answer pauses everything
  30 s and retries the value. More than 10 values waiting at any time (a new field on a big collection, a changed
  prompt, opening the app on a pile of them) stops everything until a modal asks "Generate N AI values?" ("Not now"
  drops them for the session); a pause switch in Settings → AI sends no request at all. Results are stored via
  `Repository.setGenerated` (which leaves the item's `updatedAt` alone). Without a model everything waits; failures
  show their reason in place and "Retry" in the AI icon's popover (`AiStatusButton` in `ui/AiBanner.tsx`, left of the
  sync icon and only there while something needs saying: not set up, paused, writing many, failed); items have
  a "Generate again" button in the label row whose popover shows when the value was generated (or edited) and takes
  a nudge for that value, sent once and not kept. AI fields are skipped by duplicate and the new-item form.
  **It behaves as its output's kind** (`valueKind` in `domain/model.ts`: Text as a text field, Number as a number,
  Markdown as a Markdown field): its filter operators, value box (the field's existing values for is / is not), sorting,
  grouping and search are that kind's (`KIND_RULES` has no `ai` rules); only a group's preset never sets it.
  **Values can be typed over** (item page, table cells for text and numbers; `editableField` edits an AI field as its
  output type): an edited value is stored with `edited` in `value_json` and an empty fingerprint, which the next look at
  the item (`aiStaleness` "adopt", `Repository.acceptEdit`) replaces with the prompt as it reads then. It is never
  made again by itself: when that prompt changes ("ask"), `AiService.offerOverrides` collects the values and a modal
  asks "Replace what you typed?" ("Generate again" replaces them; "Keep mine", also on closing, keeps them as right for
  the item as it is now). "Generate again" and the nudge replace a typed value without that question (the user asked).
  `app/aiScan.ts` sorts values into generate / adopt / ask for both the views and the backfill.
  Prompts are worked out by one code path for the views and the backfill (`domain/refOptions.ts` decides how a
  referenced item is labelled, `aiScan.ts` what a value needs; a missing reference reads as nothing everywhere), so they
  always reach the same fingerprint for the same data. Known trade-offs: two devices that find a stale item at once both ask the
  model (the last write wins, they agree after sync); a changed prompt costs one call per item; a model's answer can
  differ each time, so "regenerate" can change a value.
- **Settings** (`#/settings`, `pages/SettingsPage.tsx`, the last node of the side nav, pinned at its bottom with Help: `NavFooter`): tabs
  Server (`ui/ServerConnection.tsx`; `?section=server`, the default: the server's address and token, Save, "Test
  connection" (`SyncControl.testServer`: `/api/health`, then whether the token is accepted; nothing saved) and Disconnect;
  sync, the server's model, remote collections and API tokens all use it), Sync (`ui/SyncSettings.tsx`; `?section=sync`: the
  "Sync this device" switch and "Download images", both applied at once, the state, Wipe local / server database),
  Backup (`ui/BackupSettings.tsx`; `?section=backup`: "Download backup" saves the local database as `kubus-backup-YYYY-MM-DD.sqlite`
  and says what it holds; "Restore from backup…" picks a file, refuses one that is no Kubus database or is a newer app's with the reason,
  asks "Replace all data on this device?", replaces everything, leaves sync off and reloads; docs/sync.md "Backup and restore"),
  Connections (`ui/ConnectionSettings.tsx`; `?section=connections`: the server's remote sources, each set up by its kind's own fields, Host / Port / Database / User for PostgreSQL and so on, as the server describes them; docs/sync.md "Remote sources"; listed as a table like the list pages, name, kind,
  edit and delete icons, each one's problem or warnings above it, and "Add connection": a connection's name or edit icon
  opens its settings in a dialog, `?source=<id>` (`new` for one being added), whose Save stores them on the server at once;
  delete asks first) and AI
  (`ui/AiSettings.tsx`; `?section=ai`) and API tokens (`ui/ApiTokens.tsx`; `?section=tokens`, once connected: the server's
  tokens listed with access, made and last used, revoked after a confirmation, made with a name and Read / Read & write, the
  new token shown once in a dialog with a copy button; docs/sync.md "The API"). Connections and the server's half of AI are the server's own settings, the same
  for every device, stored on the server, keys and passwords write-only (docs/sync.md "The server's settings"; each tab
  saves its part on top of what the server holds then: `ui/useServerSettings.ts`). AI is the language model of this
  device, and its "Language model" dropdown also picks which one the boxes below it set up: "From server" (the default
  for a device without its own; the boxes are the server's address, key and models, saved to the server; asked
  for at `GET /api/ai` and called through the server's proxy `/api/ai/chat/completions` and `/api/ai/models` with the
  sync token, so its key stays on the server: `server/src/ai.ts`, `AiService.providerOf`), or "Local": the address of an OpenAI-style API (any provider: OpenAI, OpenRouter, Ollama, LM Studio, …; nothing is preset), the key and two models, each a combo box over the provider's `/models` (any name can be typed): one for AI fields (runs for every value: fast and cheap) and one for writing components (a stronger one; empty = the field model). `AiService.client("field" | "code")` picks it. Stored per device
  (`kubus.ai` in localStorage), never synced. The sync status icon (tab strip, top right) only shows the state; its
  popover tells more and has "Configure sync".
- **Help** (`#/help`, `pages/HelpPage.tsx`, above Settings in the side nav): tabs along the top like Settings
  (`?section=components|api`), each shown exactly like an item page (one Markdown field with its name hidden; it
  reuses `ViewField`). Components: components and `{{ }}` code, `app/src/help/components.md`, which **must be kept
  current** when components, `$` names or AI fields change: it is also what "Write with AI" gives the model. API: the
  server's HTTP API and webhooks, `app/src/help/api.md`, kept current with `app/src/headless`.
- **Images have thumbnails** (`ui/thumbnails.ts`): a small copy (shortest side 512 px) made when an image is stored
  (or first shown small), synced like any file. Table cells and cards show it; item pages, Markdown and the
  Lightbox show the full-size image. Settings → Sync → "Download images": all full size after each sync (offline,
  the default), or full size only when opened (thumbnails only until then; for phones with many photos).
- **Write with AI** (component editor, `ui/WriteWithAi.tsx`, `domain/componentWriter.ts`): a few words in, the model writes
  the component's code, description and output (and the name when empty) from the Help text and the fields of the
  preview's collection (else all collections); it only changes the form (not saving drops it) and its box empties, as the next request changes what was just written.
- **Blocks** (`app/src/domain/views.ts` `ViewBlock`, `app/src/views/BlockView.tsx`): a collection
  view is a filter plus a list of blocks; each block shows items one way (table, cards, a chart, a map, a
  component) with its own sort and grouping, fields (`FieldLayout`) and
  type options. It always builds on the view's filter (on an item page, the page's): its own rules,
  in its Filter menu, come after the view's (`ViewQuery.inherited`, `domain/filterTree.ts`), each joined by
  And (narrows it) or Or (an exception to it); its Filter button is blue while it has rules of its own. Every block, also a
  view's only one, has a header (`ui/SectionHeader.tsx`, shared with item fields' label rows): its
  name styled as an item field's label with its block type's icon (its title, else its component's
  name or "Table" / "Cards"; set under Block settings), a collapse caret after it (clicking the name
  collapses too), and its menus at the right; blocks are separated by a line, like item fields. In a
  collection view the header can be hidden (tag icon in View settings' block list,
  `ViewBlock.hideHeader`, stored right away), on an item page with the layout's name toggle (a
  Markdown block too: unnamed, it is headed "Markdown" like any block): the header row goes with
  its menus (no buttons at all), so the content keeps the full width; the block can't collapse. A
  table block's Fields popover has the same name toggle per field (hides that column's header label, `hiddenLabels`). A
  field shown without its name does the same with its label row's buttons ("Generate again"). The line between fields and
  blocks stays either way: a hidden header or name never joins two sections. What
  arranges a view is stored right away, applied to the shown and the saved view alike, so it never
  marks the view changed: adding, removing (asks first) and reordering blocks, a block's type
  ("Show as"), its type options (incl. the component), name and, on item
  pages, its collection; collapsed blocks and groups (`Collapsed`, in the view's config / the item
  view; groups per grouped-by field). What changes which items show, and how, waits for Save
  changes: filters, sort, grouping and fields (`onChange` vs `onSet` in `BlockView`; `arrange` in
  the pages). The toolbar holds only the view's
  search, filter and settings (at the right of its tab bar). The order of the tabs is changed in the settings only (no
  dragging): "Move left" / "Move right" beside the name in View settings, Tab settings and an item view's Page layout, stored
  at once (`orderViews`, `orderDashboardViews` in one change; an item view's order is its collection's list; `movedId`). "Show number of items" in a collection view's View settings (per view, stored right away; not a dashboard's
  nor a remote collection's) puts the number of items it shows on its tab, "All (12)": those its blocks list, by the view's filter and each
  block's own, an item in several blocks counted once (`shownCount`; a chart's only in a view of nothing else; the shown view's as
  it is now, with its search). "Show filter bar" in View settings (per view, stored right away with
  it) puts the filter on a bar below the tabs instead: the Filter button and the view's date period with ‹ › to step it, a
  "most recent" button (this week, month, …, rolling) and a kind switch (Hour to Year); each step is an unsaved change of the
  view's filter (docs/views-and-workspace.md, "Filter bar"). View settings lists the blocks (reorder, remove, "Add block" = a
  copy of the last; a view keeps one). Item pages hold blocks too, among the
  fields (`ItemLayout.blocks`, their ids in `fields`): a block there may list another collection
  (`ViewBlock.collectionId`) and filter on the page's item (rule values `$item` = this item,
  `$item.<fieldId>` = one of its values: what a reference field points to, or a value of the same
  kind to compare with, picked by name, "This Book's Year"; `resolvePageValues`), so
  "Books by this Author" is a table on the Author's pages. A block of the page's own collection
  can also be filtered on the item itself: "Item is This Book" (`SELF_FIELD` `$id`, a filter-only
  field, `filterFields`; a remote row by its key), e.g. a gauge of the page's book's pages read; a new item added there gets the
  filter's references and checkbox values (`filterPreset`). On item pages the same split holds: arranging the page
  (its layout: fields and blocks and their order, names shown, editable, hide empty) is stored
  right away too; only what a block shows waits for Save changes.
- **Several collections in one block** (merged collections: `domain/mergedCollection.ts` `mergeCollections`, `domain/mergedRows.ts`,
  `views/useMergedResult.ts`, `views/MergeFields.tsx`): on a dashboard only (see Dashboards), a block's Collections picker (Block
  settings) takes more than one collection, native and remote mixed (Backlinks isn't offered there, a list field's entries only alone).
  Elsewhere a block lists one: a collection view's block its view's collection, or the entries of one of its list fields (a Collection
  dropdown, offered when it has one), an item page's block the one its **Collection** dropdown picks (any collection, Backlinks, a list
  field's entries); merging (`listedCollection`) happens only for a block on a dashboard (`BlockPlace`
  "dashboard"). The API refuses several outside a dashboard (400, Help → API). Taken back to one, the block starts as a plain block
  of it. The block then reads them as one
  read-only collection made when it is shown (never stored: the block keeps `ViewBlock.collectionIds` and `merges`, JSON in the
  dashboard view's config, no schema or sync change). Columns: fields of one
  name (case aside) whose types fit are one column (the matrix, `canShow`: text, Markdown and HTML show each other; a date also a
  date & time, shown as its day in the device's time zone; a date & time only a date & time; number, checkbox and list only their own type),
  a field only one collection has is a column that is empty for the others' rows, fields of one name that can't be shown alike are
  separate columns, the later ones named with their collection ("Total (Shop sales)"); references, images, checklists and component
  fields are left out. Always there: Collection (the part a row is from; never the title unless chosen), Title, Created and Updated
  (rows of a remote collection have neither). Fields → Merge fields merges two differently named fields of different collections that
  fit (Total and Price as Amount; stored with the block, "Unmerge" takes it apart); the block's choice of fields stays (`carryShownFields`:
  a merged column is shown where the first shown field it holds was, taken apart its fields take its place). The columns showing
  the parts' own titles (a part's title field, else its first text field) come first, wherever they were merged; one column holding every
  part's title is the merged collection's title field. Column ids are stable (`merged:name:<name>`,
  `merged:<id>`, `merged:collection`), so the block's fields, filters, sort, grouping and chart settings stay. The dashboard's filter
  reaches the columns that show its fields (`dashboardFiltersFor`; see Dashboards). How rows come: a native part's items become merged items in memory and the query runs over
  them (`applyQuery`); a remote part is asked by its source with the query rewritten to its columns (`partProjection` + `sourceQuery`:
  no connector changes); a rule on a column a part has no field for (or on Collection) holds for all of that part's rows or none, by whether
  the rule matches an empty value (`ConstantFields`); a sort on such a column is dropped for that part. Paging is a k-way merge
  (`MergedCursor`): each part's page comes in its own order, the merged list takes the next row in the query's sort order, a part is asked for
  its next page only when its rows are used up (Show more across parts); grouped, the groups' sizes and the total are summed over the
  parts, groups are listed in the query's order (by value or summed size) and a group's rows come from every part before the next group's.
  A chart or stat loads every part's rows (a remote part's pages one after the other, with the loading bar and its ×). Text sorts in the app's
  order; a remote part comes in its source's collation, so rows of text sorted by a source that orders differently can be slightly out of
  order in the merged list. Group dates by month, week and the like aren't offered while a part is remote (its source groups by the value).
  Rows are read-only (`isReadOnly`: no edit, add or delete, no "Fields are editable") and open their own item or remote row (`itemPath`;
  the row id is `<collection id>:<item id>`). A collection that is deleted, or a merged column that lost a field, is a warning on the block
  (the rest is shown), never a crash. Component blocks see the merged items as `$items`. Terms: "merged collection" is runtime only; the UI says "Collections".
- **Dashboards** (`#/dashboards`, `#/dashboards/<id>`, `domain/dashboards.ts`, `pages/DashboardsPage.tsx`, `pages/DashboardPage.tsx`;
  tables `dashboards`, `dashboard_views`, docs/data-model.md): pages of blocks of any collections, belonging to none. The side
  nav's **Dashboards** branch (Carbon's Dashboard icon, between Bookmarks and Collections) opens the list page and lists the shown
  space's dashboards below it; the list page (name with icon, description, spaces; delete) has **New dashboard**, which makes
  "Dashboard" ("Dashboard 2", …) at once, shown only in the active space (`spaceIds: [space]`), with a first empty view, and opens
  it with Dashboard settings open and the name selected. The page's header shows its icon (default Carbon's Dashboard,
  `dashboardIcon`) and name; Dashboard settings (gear) edits the icon and name, the description (the header's subtitle) and its
  Spaces (none chosen = every space), each stored at once; the trash icon deletes it (asks; its views in every space and their
  bookmarks go too). Its views work like a collection's views: per space (a space it is shown in without views of its own shows
  copies of the views of the space it was first given views in, stored there all at once, `storeDashboardViews`, before one is changed,
  starred or bookmarked), " *" for unsaved changes, "+" (a copy of what is shown, named "New", opened with View settings and its name
  selected), Save changes (held while a panel is open), delete (not the last), star, bookmark, search in its blocks, Filter and
  **Tab settings**: Tab name, Show filter bar (default off), Full width (default on), Fields are editable and the block list
  (reorder, header, remove: a view may have no blocks; Add block). What changes the shown items (the view's filter, a block's filter,
  sort, grouping, fields, Fields are editable) waits for Save changes; arranging (blocks, their type, options, name and collections),
  the view's name, Show filter bar, Full width and collapsing are stored at once. A view without blocks shows an empty state with
  Add block (disabled while there is no collection). A new block lists the collection of the view's last block (else the space's
  first) and is changed in Block settings → Collections: one, or several read as one ("Several collections in one block"; Backlinks
  isn't offered). A block just added is being set up: its Block settings open by themselves and it reads nothing (no remote rows, no
  query; "Shown once Block settings close") until they close, so the collection and type it merely starts with (a chart of every
  row of a large remote table) aren't read for nothing (`BlockView`'s `onSetUp`; the ids being set up are the page's state, never
  stored: after a reload the block reads at once). A new block of a time series (a remote collection read by time, `sourcePeriod`),
  added or switched to in Collections, starts with its last 7 days as its own filter, unless the tab's filter already holds a date
  (`newDashboardBlock`, `datedTab`). The view's filter is edited over the fields of all its blocks' collections (`dashboardScope`, `pageFilterScope`
  with "Date" first): a rule on a field narrows the blocks listing that field's collection (a merged block: the column showing it), a
  rule on **Date** (`DASHBOARD_DATE`, `$date`) each block's own first date or date & time field (a block without one is left alone),
  so the filter bar's period (on Date unless another field is picked) steps every dated block at once (`dashboardFiltersFor`, applied
  by `BlockView` for `place="dashboard"`); a block's own filter builds on it ("the dashboard's filter"). A block whose collections
  were all deleted shows a warning (closing it removes the block). Remote collections' blocks read their source a page at a time, with
  "Read the remote collections again" in the tab bar. Blocks stand in rows as on a collection view ("Blocks side by side"). Component blocks see their block's items as `$items`; there is no `$item` on a dashboard.
- **Backlinks** (`domain/backlinks.ts`, `views/useBacklinks.ts`, docs/data-model.md "Item links"): the items that link to an item. A link is a
  reference field's item(s) (Item, List of items) or a link to an item in a Markdown, HTML or AI text
  (`#/collections/<c>/items/<id>`, whatever of its page the link names: a field, view or block counts as the item; the new item
  form doesn't). On an item page a block can list **Backlinks**, offered only in the Collection dropdown of such blocks (Block settings;
  `VIRTUAL_COLLECTIONS`; it is not in the store's collections, the side nav or any other picker): a virtual collection (`Collection.virtual`,
  read-only like a remote one: `isReadOnly`, so its rows only open) with one row per link from a live native item of the shown space
  that isn't the item itself, also for a remote collection's row. Fields: Item (a Markdown link to the linking item), Title (its label,
  the collection's title), Collection (its plural name: group by it), Field (the name of the field its link is in); Created and Updated
  are the linking item's. Every block type shows it (table, cards, chart, map, a Component block over `$items` / `$groups`) with filter, sort
  and group; a new block starts with Title, Collection, Field and Updated (the title is already the row's link, `BACKLINKS_FIELDS`). A row opens
  the linking item (`itemPath`). Its rows are read when the page shows and again with every item change (`useBacklinkData`,
  `Repository.listBacklinks`). No backlinks to collections, views or blocks. Text in Component and string fields isn't scanned (not stored / not a link).
- **A list field's entries in a block** (`domain/listEntries.ts`, `views/useListData.tsx`): a block can list the entries of a list field
  (Checklist, List of strings, List of numbers, List of items) of every item of a collection, as rows: a virtual collection
  (`Collection.virtual` "list", `listOf`; id `$list:<field id>` in `ViewBlock.collectionId`), named "Books / Todo", offered in the Collection
  dropdown of an item page's block (every native collection's list fields), of a collection view's block (its own list fields; not under
  the view's filter, which is over the items) and in a dashboard block's Collections (alone, never merged with others). Fields: the item the
  entry is in (a reference named after the collection, "Book": a new block on that collection's item page starts filtered to the page's item,
  `newPageBlock`), the entry (named after the field; a checklist's text, a string, a number), a checklist's **Done** (with the field's toggle
  icon), and **Position** (1, 2, … in the list); a list of items' rows are the entries' items themselves with their own fields (component fields
  as shown) plus the item and Position (a list whose target is a remote collection isn't offered). Every block type, filter, sort and group
  works (group a checklist by Done, numbers in a chart). Rows are made from the shared item cache (`entryItems`, unchanged rows keep their
  identity); they open their item's page at the field (`?field=`), a list of items' row the entry's item (`entryPath`). Read-only (`isReadOnly`)
  but for ticking a checklist's Done, which writes that entry back into its item's value (`entryActions`, `withEntryChanged`: found by its
  place, or by its text when the list changed; the value read from the database, not the cache). On an item page whose fields are editable,
  a checklist's, a list of strings' or numbers' entries (`entriesEditable`) are also edited in place (their text: the title column is then
  no link), added with the table's add row (to the page's item, at the end; in a group, with its Done) and deleted (at once, not asked: an entry is a line; deleting an item is still asked):
  `withEntryAdded`, `withEntryRemoved`. Never where an entry is (its item, Position: `isEntryPlace`), and nowhere else: a collection view or
  dashboard would have no item to add an entry to. Nothing is stored: when the field goes, a collection view's block lists the collection again, an
  item page's or dashboard's block shows "Block without collection". The API takes `$list:<field id>` as a block's `collectionId` (Help → API).
- **Field order and layouts** (`app/src/domain/fieldLayout.ts`, `ui/FieldOrderEditor.tsx`): one
  approach for which fields show in which order: a block's fields (table columns, card fields)
  and item pages (`orderFields`; null = all in the collection's order). Item pages show an item view
  (`collections.item_views`, JSON: name + layout = editable, field names shown, fields and blocks + order):
  the starred one, else the first (no per-item choice: `items.item_view_id` is unused, kept as it was stored).
  Once a collection has item views its item pages show them as tabs with "+", delete, star (default for all items) and,
  beside it as on a collection page, the bookmark (the item as the shown view shows it). The layout popover edits the
  shown view's layout, stored right away; changes to what its blocks show are unsaved, saved like
  a collection page's views (Save changes beside the tabs, left of the bar's other buttons and
  never in its "⋮" menu; no Discard: a click on the view's tab, or leaving the page, shows it as saved; "+" after the tabs makes a
  new view of what is shown, unsaved changes included). A collection always has at least one item view:
  without stored ones it is a virtual "Default" (`withDefaultItemView`, id `default`), stored once
  changed; the last view can't be deleted. Both tab bars (collection page, item pages) are always
  shown, also for a single view (the bookmark button lives there); a changed
  view's tab shows " *"; bookmarking or starring the virtual "All" view stores it first. When a layout hides
  fields or isn't editable, an edit icon switches to the standard page (all fields, editable)
  for the time being. Every labelled field collapses like a block: a caret before its label (clicking the name collapses too)
  (`FieldCollapse` context, read by `FieldLabel`, so view and edit mode look alike), stored right
  away with the item view's `Collapsed` (field ids among the block ids). The layout's name toggle
  (tag icon, `hiddenLabels`) also covers blocks there: it hides the block's header (its menus move to a "⋮" beside it).
- **Linked blocks** (`views/LinkedBlock.tsx`, `domain/linkedBlocks.ts`; Show as "Linked block"): a block that shows another
  block, of a collection view, an item's page or a dashboard view, as it is set up there: its collection, filter, sort,
  fields, type and options, under that page's filter, and on an item page with that item as the page's item (its "this
  item" filters and `$item`). So a chart is made once and shown on any page; a change to the original shows everywhere
  it is linked. It can also show one field of an item (`book/dune#author`, stored `…/items/<item>?field=<field>`): its value
  as the item's page shows it (a component field computed; `ItemPage`'s `ViewField`), read-only, named "Dune / Author"
  unless titled. Its only setting is the link, written by name like any internal link and picked from the same list
  (`books/reading-list#chart`, `book/dune#chart`, `dashboards/health#chart`; chosen in its Block settings, which open by themselves while it has none: `unset`; no in-page field, and no Collection picker there,
  `inheritsCollection`: everything comes from the original) and
  stored by id (`options.href`, the stored form of links, so renames break nothing); its header takes the original's
  name (`options.name`, kept as last shown) unless it has a title of its own. What is shown is read-only here: the
  original's menus aren't offered (its settings are changed on the original, "Open original" in Block settings), a
  Markdown block's text isn't edited through it (`useLinked`, `views/linkChain.ts`), and its groups collapse for the
  time being only; values are edited in place where the original's page lets them be. The block is found by its id in
  the view the link names, else the page's default one, else any of that page's views (a block moved to another view
  keeps its id). A deleted original, item or view says so; a block linking to itself, or more than four linked blocks
  inside one another, stops with a message (`linkProblem`). A link to a field (`book/dune#author`) isn't a block and is
  refused, as is a block of a remote row's page. Nothing new is stored: the block is in its view's config like any other.
- **Blocks side by side** (`domain/blockRows.ts`, `views/BlockRows.tsx`): a collection view's, an item page's or a
  dashboard view's blocks stand in rows, with or without "Full width" (its 700px column is wide enough). Stored on the
  blocks, the list staying the page's order: `beside` (it joins the row of the block just before it; on an item page a
  field in between starts a new row), `width` (its share of the row in percent; absent = equal) and, on a row's first
  block, the row's height: `rowFit` (absent: as its tallest block; "shortest": as its shortest) and `rowHeight` (rem: at
  most that tall with the tallest, at least with the shortest; `rowMaxHeight`, its name before the fit, is read as it). At
  most 4 to a row. Where the row is at least 40rem wide (measured on the row, so a narrow tiled pane counts like a phone) its blocks
  stand side by side on lines by their widths (`rowLines`, `blockWidths`): each block's width is its share of the row as
  if unbroken, 15rem at least, and a line takes blocks in order while they fit, the next starting a new line (equal
  shares: 2 blocks from 40rem, 3 from 49rem, 4 from 66rem; a wide block breaks sooner than narrow ones, and moving a
  divider can move a break). Every line is the row's height as if unbroken, split by its blocks' widths; the divider
  resizes only a row on one line
  its blocks stand side by side, each its share, all exactly as tall as the row: the part of each below its name is the
  row's tallest or shortest block's own height (`rowHeightPx`: what a table, cards or text take, overhang included; a
  chart's, map's or HTML component's Height at its Aspect ratio, `BlockUses.ownHeight`, measured by an invisible
  `.block__own`), limited by the row's height; what is taller scrolls inside, while a chart, map or HTML component fills
  the row (`blockHeightCss` reads `--row-fill-box`) and never scrolls; a meter or compact chart (`fixedHeight`) never
  scrolls either: the row is at least as tall, and it is centred in it (a stat fills the row, never less tall than its text and a 4rem sparkline). With nothing measured (all collapsed), the row's height, else 24rem. A row of one block keeps its own height, only limited (at most / at least). Narrower (a
  phone), a row's blocks stack exactly as blocks always did, their heights their own, nothing limited or scrolling inside:
  a dashboard is a list there. A block is placed by dragging its name onto another block: its left or right quarter puts
  it beside that block (side by side only; that half of the block is highlighted), its top or bottom half in a row of its
  own above or below that block's row (the top or bottom half of the whole row highlighted); the divider between two blocks moves their shares in 5%
  steps (drag it, or focus it and use the arrow keys; each block keeps at least 15rem, `MIN_COLUMN_REM`, and a share
  stored on a wider screen squeezes none below it). In a row of several, what is wider than its
  share scrolls sideways inside the block, never the page. Block settings opens with Name, then "Beside the block above" (only where a block
  is right above it with room in its row), then Show as and the type's own settings; in a row of several blocks (only there
  they apply) its Display section (a chart's own, else one of its own: `BlockTypeDefinition.displaySection`, the `display`
  prop) has Row height (As its tallest / shortest block) and Max / Min height (rem; empty: none). All of it is arranging: stored at once, no " *"; a block put beside another in Block settings moves once the panel
  closes (held with `usePanelsOpen().hold`: it would move its open panel). A row stays sound when it changes (`Arrangement` in
  `blockRows.ts`): the next block takes over a removed or moved first block's settings, a changed row gets equal shares
  again, and a block reordered in the block list (or a Fields list) away from the block it was beside starts a row of its
  own (`reordered`). On an item page fields are dragged by their name too (above or below a field or a row of blocks,
  never beside), and a drop there turns an item view showing all fields into the list of its fields and blocks in the
  order shown (a field added to the collection later is then left out, as with any list). Not while the standard page
  (edit icon) is shown. **Collapsing is stored per block** (the view's `Collapsed`), shown per row
  (`rowCollapse`): side by side, a row is collapsed while any of its blocks is; its caret then expands them all, and on an
  expanded row collapses the block it belongs to. Where a row's blocks stack (a phone, a narrow pane: `RowSideBySide`) each
  collapses on its own, and a block dragged out of its row keeps its own state. The block list (View settings, Tab settings)
  has **Duplicate block**: the same block with all its settings, in a row of its own after the original's (`withCopy`).
- **Charts line up** (`domain/chartAlign.ts` the rule, `views/chartAlign.tsx` measuring and applying, around a page's
  blocks in `BlockRows`): a chart's drawn box (an axis chart's plot area, a meter's bar, a pie's circle, a gauge's arc, a
  radar's web, a treemap's tiles, a word cloud's words, a map's shape, a sparkline's line) lines up with those of its
  neighbours of the same family (every axis chart is one family, heatmaps included; a meter only with meters, …), instead
  of each filling its block its own way (a legend, a right axis or wider tick labels moved the box): side by side (one line
  of a row: the same height there) the tops and bottoms; above / below, charts with the same left edge (after their Width)
  the left side, those with the same right edge too the right side. Charts that fill their box are padded inside it (drawn
  that much smaller: the block keeps its size, nothing around moves). Those Carbon draws centred (pie and donut, gauge,
  radar, map) get a box as wide as what they draw (`fit`, ChartCanvas: measured at the block's width, then at its left
  like every part of a page) and are then padded the same way: side by side they are drawn at the smallest diameter of
  the line (tops and bottoms matching), above / below their left (and right) sides line up. Those with a height of their
  own (a meter, a sparkline) and a word cloud (Carbon lays its words out anew in any room: its box can't be fitted to
  them) line up only their tops side by side, moved down within the room they have, and not sideways. Always on. A chart is drawn as soon as its data is in; when one arrives or is drawn
  again (a remote block's rows, a new legend), the page works the padding out again a frame later (and measures once more
  after 250ms and 1s: an axis's labels settle without telling) and redraws only the charts whose padding changed (a pixel
  or more; one changed more than six times in two seconds is left as it is for a while: no swinging between layouts).
  A stat's sparkline isn't lined up.
- **Full width** (a checkbox in a collection view's View settings, an item view's Page layout popover and a dashboard view's
  settings): on, the page uses the pane's whole width (as collection views always did); off, it keeps to the narrow
  700px column of an item page, centred. Defaults (absent): collection views and dashboard views on, item views off, so
  every view made before it looks as it did (`isFullWidth`, `FULL_WIDTH_DEFAULT` in `domain/views.ts`). Stored with the
  view as soon as it is set (`fullWidth` in the view's config JSON, on the `ItemView` in `collections.item_views`), like
  "Show filter bar": no " *", nothing to save. The page changes width once the panel closes (`usePanelsOpen().hold`):
  the toolbar's buttons would move under the open panel. The standard page (edit icon) keeps the item view's width; a new
  item's page is always narrow.
- **Spaces** (`app/src/domain/spaces.ts`, table `spaces`, `#/spaces`): separate environments (e.g.
  Work / Private) in one database. Every item belongs to one space (`items.space_id`) and shows only
  there; collections (fields, item views) and components are shared. A collection can be
  limited to some spaces (`collections.space_ids`, JSON; null = all; picked in the collection editor: a new native collection starts in all, a new remote one in the space it is added in).
  So can a dashboard (`dashboards.space_ids`, Dashboard settings; a new one starts in the space it is made in); its views are per
  space like collection views, and its blocks show the shown space's items.
  Collection views (`views.space_id`; starred per space; a new collection's "All" view goes into
  the space it was made in, other spaces show a virtual "All" view until one is stored), bookmarks
  (`bookmarks.space_id`) and the open tabs (`kubus.workspace.<spaceId>`) are per space;
  the shown space is per device (`kubus.space`), switched from a dropdown atop the side nav. The default space (id `default`, "Space") has no row until renamed,
  like the virtual default item view, and can't be deleted; deleting another deletes its items, views and
  bookmarks. Repository methods that list items take the space explicitly (`listItems`,
  `createItem`, `search`, `countItemsByCollection`, views, bookmarks); `getItem` and `listLabels` read every
  space (a reference may point into another space: labelled, but pickers offer only the shown
  space's items, `RefOption.elsewhere`). An item moves on its page's (i) panel (`moveItem`).
- **Home** (`#/`, `pages/HomePage.tsx`, the start page and what a new tab opens: `HOME` in `workspace/layout.ts`): the side
  nav's top-level sections (Bookmarks, Collections, Remotes when shown, Dashboards, Components) as cards, styled as a cards
  block's, each with what it holds in the space ("3 collections") and opening its page; below them the space's bookmarks, the
  Bookmarks page's table (`BookmarksTable`). First node of the side nav (no children) and first crumb of every breadcrumb (an icon).
  Its two blocks (Pages, Bookmarks) are shown, hidden and ordered in its Page layout popover (the item page's list, `FieldOrderEditor`)
  and collapse by their header's caret, as blocks elsewhere; "Hide empty cards" there leaves out the cards of pages holding
  nothing in the space ("0 dashboards"); stored as the synced setting `home` (`settings` table, `domain/home.ts`), so
  every device has the same Home.
- **Bookmarks** (`app/src/domain/bookmarks.ts`, table `bookmarks`): a bookmark is a link to any page of the app a link can name
  ("Links to pages of the app" below): a collection, a collection view, an item (under an item view), a field of an item's page (opened with the
  field flashed), a block, a dashboard, a dashboard view. Stored as the link itself by id (`bookmarks.link`, as a Markdown link
  stores it: `#/collections/<id>/items/<id>?view=<id>&field=<id>`), so renames break nothing. A bookmark icon on a view or a
  dashboard's view (tab strip, next to the star) and on an item (page header, next to (i)) toggles one in the side nav's Bookmarks
  branch (of the shown space); the item's stores the item view shown when it isn't the item's default (`book/dune/details`), else
  just the item (`book/dune`). A copied dashboard view or the virtual "All" view is stored first. The Bookmarks page's New bookmark
  is one field searched as a link is (`LinkTargetInput`, the link picker's list): a name, part of one, or a link typed or pasted
  (`book/dune#author`); it offers every page not bookmarked yet (`filter`, applied in `searchLinkTargets` so the list stays full),
  and Add takes what was typed when nothing was picked (`linkTargetOf`, as the API does; "names no page" / "Already bookmarked" under the field). Its icon and "where" (`ui/bookmarkPlace.ts`: "Field of Dune",
  "View of Books", …) come from the link. Labels are snapshots, refreshed while the bookmarked page is shown. When what a link names
  is deleted (an item, a view of any kind, a collection, a dashboard, a field or block removed in its editor), its bookmarks are
  deleted with it (`bookmarkCondition` in `domain/bookmarks.ts`, SqliteRepository `bookmarksOf`); moving an item to another
  space deletes its bookmarks in the old one. A remote collection's row has no stored item: its bookmark lasts as long as the
  collection.
- **Created and Updated** are pickable like fields (`META_FIELDS`, ids `$created` / `$updated`) but hidden by default: a
  layout that never chose its fields (`fields: null`: item pages, table columns, card fields) leaves them out
  (`orderFields`, `itemPageFields` in `domain/fieldLayout.ts`, the field selection's unticked rows); ticking them stores an explicit
  list, which keeps them.
- **Links open any scheme** (https, mailto, tel, spotify:, obsidian:, … open the app registered
  for it) except blocked ones (javascript:, data:, file:, …): `isOpenableUrl` / `safeUrl` in
  `platform/openExternal.ts`, used by Markdown (react-markdown's `urlTransform`), cells and the
  editor; the Tauri opener scope (`desktop/capabilities/default.json`) denies the same schemes.
- **Links to pages of the app** (`domain/links.ts`, `app/useLinks.ts`): plain GFM links without a scheme, written
  by name: `books` (collection, default view), `books/reading-list#table` (view, block), `book/dune#author`
  (item by the singular name; field or block), `book/dune/compact#author` (under an item view); `views/` /
  `items/` after the collection name force the kind. Names match as slugs (lower case, hyphens; a repeat gets
  `-1`). Stored by id (`#/collections/<id>/items?view=&block=`, `…/items/<id>?view=&field=|block=`), so renames
  break nothing: the link dialog converts on Apply, and the editor's popover and dialog show the name form
  again. A name link typed or pasted into the Markdown editor is converted as soon as it names a page (each
  href tried once per editor); one that names nothing stays as written and is resolved when clicked. `?block=` /
  `?field=` scroll to the target and flash it (`ui/useLinkTarget.ts`; blocks carry `data-block-id`, item page
  fields are found by their place among the page's entries). A link to a field opens the item's page under its item view (the
  one named, else the one it opens with) when that view shows the field (listed, and not empty under "Hide empty fields":
  `showsField`), else the standard page with every field (as the edit icon shows it), scrolled to the field there. Dashboards the same way, under `dashboards/`:
  `dashboards` (the Dashboards page), `dashboards/health` (a dashboard, its default view), `dashboards/health/daily` (a view of
  the shown space), `dashboards/health/daily#chart` (a block of it; `dashboards/health#chart` of the default view); stored as
  `#/dashboards/<id>?view=<tab>&block=<id>`. A view that is a copy of another space's (domain/dashboards.ts) is stored by the
  id of the view it copies (`tabLinkId`; `findTab` finds the copy by it). Dashboard names match like collection names (one must
  fit). A collection called "Dashboards" keeps `dashboards` and the links under it that name no dashboard.
  **Link picker** (`ui/LinkPicker.tsx`, `domain/linkTargets.ts`, `app/useLinkTargets.ts`): typing `[text](` (text may
  be empty) or `#/` after a space in the Markdown editor opens a Carbon list at the caret of the shown space's
  collections, views and items (`item#field` lists that item's fields), filtered as typed (ranked: exact, prefix, word
  start, inside, place; what follows a leading `#/` is searched as words too, so `#/une` finds Dune; a typed or pasted address `#/collections/<id>/items…` finds the page it names, also its `view=`
  (an item view on an item) and `block=`). A link by name completes part by part (`nameLinkTargets`; the parts before the
  last match exactly as slugs, the last as typed): `books/` the collection's views (and `book/` its items; `views/` /
  `items/` force the kind), `book/dune/` the item's item views, after `#` the blocks of the collection's default view or
  of the view named (`books/reading-list#`), or the fields and blocks of the item's page under its default or named
  item view (`book/dune/compact#`; under an item view named in the link only the fields it lists, `listsField`, and the
  title field); a first part that names no collection but another page its name alone finds is read as that page's full link,
  so matching goes on past the `/` or `#` (`shortNameTargets`): an item (`dune/compact` as `book/dune/compact`, `dune#` its fields
  and blocks), a dashboard (`health/` its views, `health#` its default view's blocks), and before a `#` a collection or dashboard
  view (`reading-list#`, `daily#`: its blocks); every page of the name counts. Typed and applied without picking it resolves the
  same way when one page goes by the name (`resolveNameLink`, `shortNameLink`); `dashboards/` the shown space's dashboards, `dashboards/health/` its views and
  `dashboards/health/daily#` (or `dashboards/health#`: the default view) a view's blocks; dashboards and views are also
  found by name, and `#/dashboards/<id>…` by address. Every option shows its link by name (`describeLink`) beside its place, one line
  per row. ↑/↓ move, Enter or
  Tab choose, Escape closes it (editor keeps focus), a click chooses; choosing writes an ordinary `[text](#/collections/…)`
  link by id (the text typed, else the option's name). No Markdown syntax is added (`linkTrigger` plugin only reports the
  caret). Labels come from `Repository.listLabels`, per collection, read when first needed. The Edit link dialog's URL
  field offers the same list under it while a page of the app is typed (`ui/LinkTargetInput.tsx`; Escape closes the list,
  not the dialog); a choice writes the link by name, stored by id on Apply.
- **Web addresses and app links in plain values are links** (`Highlight`'s `links`, `splitUrls`): anything written as
  `scheme:…` (`https://…`, `spotify:album:…`, `mailto:…`, `obsidian://…`; a scheme of at least two characters, so a drive
  letter `C:\…` isn't one, and the link going on right after the colon, so "Note: done" is text) in text, list and
  checklist entries, AI and component text (cells, card fields, the item page) opens outside the app, an app's link in
  its app (`openExternal`; not the item, nor the value's editor); a blocked scheme (`javascript:`, `file:`) stays text. In
  Markdown, GFM links bare web addresses only: an app link there is written `<spotify:album:…>` (a CommonMark autolink). Never in titles (the title is the item's own link, or edited by a click), group
  titles or search results.
- **Tags** (`domain/tags.ts`): `#name` anywhere in text (letters, digits, `_`, `-`, `/` for nested
  `#books/to-read`; at least one letter; not inside a word, `##`, `&#1;` or a URL). Not Markdown syntax: a value stays
  plain GFM and a tag is text in it. Every place that shows text renders it as a Carbon tag (shaped like the collection pills in search; hovering it shows no hover on the link or result it sits in; `ui/TagChip.tsx`)
  in the tag's colour: its place among the tags in use A to Z (`app/tagIndex.tsx`; `Repository.listTags`: the tags in items'
  values, read at start and a moment after items change) cycling through 8 of Carbon's tag colours (`TAG_COLORS`: blue,
  magenta, green, purple, teal, red, cyan, warm grey), so a tag looks the same everywhere and the `#` dropdown's list cycles neatly; a tag added or gone moves the colours of
  those after it in the alphabet. Grey, which no tag in use gets, is a tag being typed (until its item is saved) or one only in a remote source:
  plain text through `Highlight` (cells, cards, titles, lists, checklists, AI text, component text, group titles,
  search results), rendered Markdown (`rehypeTags` in `MarkdownView`; not in code or a link's text), the Markdown
  editor (decorations: the text stays as typed), HTML in its frame (the frame's script wraps the tags in the HTML as
  written, not what its scripts draw, and reports clicks). Inline, so view and editor have the same geometry.
  Typing `#` and a tag's start offers the tags in use (the list hangs from the `#`, so it doesn't move as the tag is typed; in
  New bookmark a tag bookmarks its search page, listed with Where "Tag": `isTagSearchLink`) (A to Z, those starting with what is typed before those
  containing it; `matchingTags`), each in its colour, at the caret (no heading, only the tags): in the Markdown editor (`ui/TagPicker.tsx`,
  beside the link picker) and in every plain text field, cells, item pages, list entries, the add row, the search box
  (`ui/TextTagComplete.tsx`, one for the app, watching what is typed; not a number, date, picker or code field, nor one
  marked `data-no-tags`); ↑ ↓ move, Enter or Tab choose (before the field's own Enter), Escape closes it.
  A search match or a selection in a tag is a darker shade of its colour: the 40 step (Carbon's tag border token; on dark, the hover shade; on a hovered tag, its own colour).
  Clicking one opens `/search?q=%23name&tag=1` (Ctrl/Cmd beside, middle click a new tab): exactly that tag and the
  tags nested in it; the same text typed in the search box is a text search (`#books` also finds `#bookshelf`).
- **Global search** (`/search?q=`, a bar over the tab strip opened by the search icon, `ui/SearchBar.tsx`; the icon sits in the right-most pane's strip but doesn't activate that pane, so the results open in the pane that was active when it was clicked): the shown space's collections
  (name, description), its dashboards (name, description), the Markdown blocks of its collection views and of the views its
  dashboards show (their text; an item view's is the same on every item, so not

  searched; a result opens the view at the block) and its items, substring match over string, markdown, HTML, AI,
  list-of-strings and checklist values, and the labels of the items an item or list-of-items field points to (ASCII case-insensitive; a full-text index is roadmap #1).
  Each result shows an excerpt of every field that matched (`pages/SearchPage.tsx`; of a Markdown one its matching blocks, a list cut to its matching items and a table to its header and matching rows, a paragraph shown without its images and the line breaks they leave and, when long, cut to the whole sentences around its match (`aroundMatch`: the match always shows, no sentence cut in half; the excerpt has no height cap), `domain/markdownExcerpt.ts`; other images as small thumbnails); a result with no visible match is left out.
  An item opens at the first field that matched (`?field=`; at the top when its title matched), a Markdown block at the block.
  A text that looks like a link address (`/`, `?`, `=` or `a#b`: `isAddressQuery`) also lists the pages whose link it fits
  (a link list: `LinkTargetList`, the picker's matching: a whole link by name such as `book/dune/compact#author` or
  `books/reading-list#table` finds that page, a part of one what it can still become), leaving out the collections and items already listed above.
- **Remote collections** (`domain/sources.ts`, `collections.source`, `fields.source_column`; docs/sync.md
  "Remote sources"): a table (for InfluxDB a bucket's measurement) of one of the server's sources, shown like any collection
  but read-only. They have a page of their own, **Remotes** (`#/remotes`, `pages/RemotesPage.tsx`: the
  Collections page's table with a Source column, `CollectionsPage remote`), in the side nav (with the
  space's remote collections below it) as soon as the server has a remote connection, or while remote
  collections exist (`app/useRemotes.ts`, `useRemotesShown`: asked again when the sync settings change or
  the server's settings are saved). They are added ("New remote collection", `#/remotes/new`) and edited
  (`#/remotes/<id>/edit`) there; the Collections page and its side-nav branch show native collections
  only (the editor sends a collection opened under the other path to its own), and a remote collection's
  pages start their breadcrumb with Remotes (`collectionsCrumb`). The collection editor's Source section (`ui/SourceSettings.tsx`)
  picks the source, a table and the key column (the
  primary key by default; assumed unique: a row's item id is its key, base64url); reading the columns
  makes a field per column (named like it, the collection named after the table), "Read columns again"
  keeps the fields' names, order and types and adds or drops the columns that came or went. A column's
  field isn't removed but hidden (the eye icon; `source.hiddenColumns`, "Hidden columns" lists them to show
  again): reading the columns again doesn't bring it back. A text
  column's field can be shown as Markdown or HTML, and a column's field as another type its values can be read as
  (`columnKinds`, `columnValue`): text as a number, checkbox, date or date & time (numbers stored as text: "3,5",
  "1,234.5"; "yes" / "0"; a Unix timestamp as a date & time), a number as text, a checkbox, or a date & time or date (a
  Unix timestamp: seconds, or milliseconds past the year 5000 in seconds), a checkbox as text or a number, a date as a date & time and
  back, a list as text. A value that doesn't convert is empty, never NaN (left out of sums and charts like a missing
  one). Such a converted field, and a component field, is filtered, sorted and grouped by in the app (the source would
  compare its own text: "10" before "9"): a block whose query uses one loads every row and runs the query over them
  (`queriesInApp`, docs/views-and-workspace.md "Group by a date or date & time field"); reading the columns again keeps it while its column can still be read so. Fields added there are component fields (computed
  for the rows shown); no AI or reference fields, no Created / Updated. Views, blocks, item views,
  bookmarks are as for any collection (stored here, synced); filters, sorts and groupings offer only
  what a column supports (`fieldOperators`, `canSort`, `canGroup`: JSON and the like only "contains" /
  "is empty"); blocks show their Limit of rows (100 unless set; a chart all) and "Show more" (`useRemoteResult`). Nothing edits them: no "New",
  no add row, no in-place editing, no delete or duplicate, checkboxes don't toggle, the item page has
  no editable fields or space; the repository refuses item writes to them too. "Read again" (the
  collection page's views bar) reads the rows again. Needs the server online; nothing is kept offline.
- **Local first.** The app works fully offline on the device's own SQLite database. Every asset is part of the build (IBM Plex included, `app/src/fonts.css`; nothing from a
  CDN) and the service worker caches all of it, so offline it looks exactly as online.
- **Future:** every open item is numbered in `docs/vision.md`, "Open items".
- **Sync.** The local SQLite is an offline-first replica of a Postgres-backed server (see "Sync with Postgres").
- **HTTP API and webhooks.** The server answers `/api/v1` for other tools (with an API token made in Settings → API tokens, read or read & write, or the devices' token), through its own copy of the
  app (the headless device), and can call webhooks on every change (`docs/sync.md`, Help → API).
- **One codebase, many shells.** Desktop runs in Tauri; iOS (and anything else) runs the same web
  build as a home-screen web app (PWA). No native-only features in the core app.
- **Responsive UI** built strictly with the Carbon Design System (`@carbon/react`): use Carbon
  components for every control (DatePicker/TimePicker, NumberInput, ComboBox, …), never native
  inputs or hand-rolled widgets.
- **Schema changes keep the data.** A device's database and the server's are migrated when the app or
  the server is updated; devices and a server of different versions keep syncing, or say which one to
  update (`docs/migrations.md`).
