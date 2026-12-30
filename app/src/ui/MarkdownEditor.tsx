import { heldText, letGoOfKeyboard } from "../platform/holdKeyboard";
import { useEffect, useId, useReducer, useRef, useState, type ReactNode, type RefObject } from "react";
import { FormLabel, IconButton, InlineNotification, Modal, Popover, PopoverContent } from "@carbon/react";
import { Edit, Launch, OverflowMenuHorizontal, OverflowMenuVertical, Unlink } from "@carbon/icons-react";
import { Editor, defaultValueCtx, editorViewCtx, editorViewOptionsCtx, rootCtx, serializerCtx } from "@milkdown/kit/core";
import type { Ctx } from "@milkdown/kit/ctx";
import { commonmark, linkSchema } from "@milkdown/kit/preset/commonmark";
import { addRowAfterCommand, gfm, selectColCommand, selectRowCommand } from "@milkdown/kit/preset/gfm";
import { CellSelection, cellAround, goToNextCell, isInTable, selectedRect } from "@milkdown/kit/prose/tables";
import { clipboard } from "@milkdown/kit/plugin/clipboard";
import { history } from "@milkdown/kit/plugin/history";
import { upload, uploadConfig, type Uploader } from "@milkdown/kit/plugin/upload";
import { InputRule } from "@milkdown/kit/prose/inputrules";
import type { Node as ProseNode } from "@milkdown/kit/prose/model";
import { Plugin, PluginKey, TextSelection } from "@milkdown/kit/prose/state";
import { Decoration, DecorationSet, type EditorView } from "@milkdown/kit/prose/view";
import { $inputRule, $prose, callCommand } from "@milkdown/kit/utils";
import { prism } from "@milkdown/plugin-prism";
import { Milkdown, MilkdownProvider, useEditor, useInstance } from "@milkdown/react";
import "@milkdown/kit/prose/view/style/prosemirror.css";
import "@milkdown/kit/prose/tables/style/tables.css";
import { useStore } from "../app/store";
import type { Repository } from "../data";
import { fileIdFromSrc, fileSrc } from "../domain/files";
import { useLinks } from "../app/useLinks";
import { parseNameLink } from "../domain/links";
import { tagBeingTyped, tagColor, tagPattern, tagSearchPath, type TagIndex } from "../domain/tags";
import { openModeOf, type OpenMode } from "../workspace/Workspace";
import type { EditStart } from "./editStart";
import { cachedFileUrl, fileUrl, IMAGE_TYPES, storeImageFile } from "./images";
import { errorMessage } from "./useConfirm";
import { tagClasses } from "./TagChip";
import { useTags } from "../app/tagIndex";
import { LINK_KEY, LINK_PICKER_OPEN, LINK_TRIGGER, LinkPicker, type LinkTrigger } from "./LinkPicker";
import { TagPicker } from "./TagPicker";
import { ShownDialog } from "./ShownDialog";
import { LinkTargetInput } from "./LinkTargetInput";
import { markdownMath } from "./markdownMath";
import { caretInText, markdownKeys } from "./markdownKeys";
import { edgeAt, LINK_SHORTCUT, markdownEdges } from "./markdownEdges";
import { insertChosen, markActive, markStretch, type InsertOption } from "./markdownActions";
import { KeyboardBar, MenuList, SelectionBar, tableItems, type BarHooks } from "./MarkdownToolbar";
import { SlashMenu } from "./SlashMenu";
import type { LinkTarget } from "../domain/linkTargets";

// Strictly GitHub Flavored Markdown: the CommonMark preset plus the GFM preset
// (tables, task lists, strikethrough, autolinks, footnotes) and nothing else.
// The other plugins add behaviour, never syntax: history, clipboard,
// upload (paste/drop images), prism (code coloring), and the local plugins below.
// Formatting is typed as Markdown, or set from the format bar (MarkdownToolbar: on a touch screen on top of the
// keyboard, with a mouse over a selection); the `/` menu inserts (SlashMenu); images are pasted, dropped or inserted;
// links are edited from their hover popover or the bar's Link.

/**
 * Tab in a table's last cell adds a row and moves into its first cell (elsewhere in a table Tab
 * moves to the next cell, GFM's own keymap; that one does nothing in the last cell).
 */
const tabAddsRow = $prose(
  (ctx) =>
    new Plugin({
      props: {
        handleKeyDown(view, event) {
          if (event.key !== "Tab" || event.shiftKey || event.ctrlKey || event.metaKey || event.altKey) return false;
          if (!isInTable(view.state)) return false;
          const rect = selectedRect(view.state);
          if (rect.bottom !== rect.map.height || rect.right !== rect.map.width) return false;
          if (!callCommand(addRowAfterCommand.key)(ctx)) return false;
          goToNextCell(1)(view.state, view.dispatch);
          return true;
        },
      },
    }),
);

/**
 * Makes GFM task items toggleable. The checkbox is drawn by CSS on the <li>
 * itself (see .md-editor__content in styles.css), so a click whose target is
 * the task <li> rather than its paragraph is a click on the checkbox.
 */
const taskToggle = $prose(
  () =>
    new Plugin({
      props: {
        handleDOMEvents: {
          mousedown(view, event) {
            const li = event.target as HTMLElement;
            if (!li.matches?.('li[data-item-type="task"]')) return false;
            const $pos = view.state.doc.resolve(view.posAtDOM(li, 0));
            for (let d = $pos.depth; d > 0; d--) {
              const node = $pos.node(d);
              if (node.type.name === "list_item" && node.attrs.checked != null) {
                event.preventDefault();
                view.dispatch(
                  view.state.tr.setNodeMarkup($pos.before(d), undefined, { ...node.attrs, checked: !node.attrs.checked }),
                );
                return true;
              }
            }
            return false;
          },
        },
      },
    }),
);

/**
 * Typing `[text](url)` turns into a link once `)` is typed (CommonMark has no
 * such input rule; pasted markdown is already parsed). Skips `![alt](src)`.
 */
const linkInputRule = $inputRule(
  (ctx) =>
    new InputRule(/(^|[^!])\[([^\]]+)\]\(([^)\s]+)\)$/, (state, match, start, end) => {
      const [, prefix, text, href] = match;
      const mark = linkSchema.type(ctx).create({ href });
      return state.tr
        .replaceWith(start + prefix.length, end, state.schema.text(text, [mark]))
        .removeStoredMark(mark.type);
    }),
);

/** A `/` typed at a line's start or after a space, and what follows it: the `/` menu (SlashMenu). */
const SLASH_BEGIN = /(?:^|\s)\/([\p{L}\p{N}-]*)$/u;

/** What is typed before the caret to begin a local link: `[text](target` (text may be empty), or `#/target` after a space. */
const LINK_BEGIN = /\[([^[\]]*)\]\(([^()]*)$/;
const LINK_BEGIN_HASH = /(?:^|\s)(#\/\S*)$/;

/**
 * The `/` menu asked for with the bar's Insert: it hangs from the caret with nothing written there, and what is typed
 * next filters it, as after a `/`. Gone once the caret leaves what was typed, or that is no word any more.
 * `asked` tells one press from the next (Escape closes only the one).
 */
const insertAsked = new PluginKey<{ from: number; asked: number } | null>("kubus-insert-asked");
const insertRequest = $prose(
  () =>
    new Plugin({
      key: insertAsked,
      state: {
        init: (): { from: number; asked: number } | null => null,
        apply(tr, value, _, state) {
          const meta = tr.getMeta(insertAsked);
          if (meta !== undefined) return meta;
          if (!value) return null;
          const from = tr.mapping.map(value.from, -1);
          const { $from, empty } = state.selection;
          if (!empty || from < $from.start() || from > $from.pos) return null;
          return /^[\p{L}\p{N}-]*$/u.test(state.doc.textBetween(from, $from.pos, undefined, "￼")) ? { ...value, from } : null;
        },
      },
    }),
);

/** The local link being typed at the caret, if one is (not in code, not inside a link, not an image's `![alt](`). */
function linkBeingTyped(view: EditorView): Omit<LinkTrigger, "caret"> | null {
  const { selection } = view.state;
  if (!selection.empty) return null;
  const { $from } = selection;
  const parent = $from.parent;
  if (!parent.isTextblock || parent.type.spec.code) return null;
  const asked = insertAsked.getState(view.state);
  if (asked) return { kind: "slash", from: asked.from, to: $from.pos, text: "", query: view.state.doc.textBetween(asked.from, $from.pos), asked: asked.asked };
  if ($from.marks().some((m) => m.type.name === "link" || m.type.spec.code)) return null;
  const before = parent.textBetween(0, $from.parentOffset, undefined, "￼");
  const link = LINK_BEGIN.exec(before);
  if (link && before[link.index - 1] !== "!") return { from: $from.pos - link[0].length, to: $from.pos, text: link[1], query: link[2] };
  const hash = LINK_BEGIN_HASH.exec(before);
  if (hash) return { from: $from.pos - hash[1].length, to: $from.pos, text: "", query: hash[1] };
  const slash = SLASH_BEGIN.exec(before);
  if (slash) return { kind: "slash", from: $from.pos - slash[1].length - 1, to: $from.pos, text: "", query: slash[1] };
  // A tag begun (`#`, then what a tag may hold): TagPicker offers the tags in use.
  const tag = tagBeingTyped(before);
  return tag ? { kind: "tag", from: $from.pos - tag.length, to: $from.pos, text: "", query: tag } : null;
}

/**
 * Tells the component around the editor (LinkPicker) that a local link is being typed, and hands it
 * the keys it takes (↑ ↓ Enter Tab Escape) while it shows its options. It adds no syntax: choosing
 * writes an ordinary `[text](target)` link.
 */
const linkTrigger = $prose(
  () =>
    new Plugin({
      props: {
        handleKeyDown(view, event) {
          const box = view.dom.closest<HTMLElement>(".md-editor");
          if (box?.dataset.linkPicker !== LINK_PICKER_OPEN || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return false;
          if (!["ArrowDown", "ArrowUp", "Enter", "Tab", "Escape"].includes(event.key)) return false;
          event.preventDefault();
          event.stopPropagation();
          view.dom.dispatchEvent(new CustomEvent(LINK_KEY, { bubbles: true, detail: event.key }));
          return true;
        },
      },
      view: () => {
        let last = "";
        return {
          update: (view) => {
            const typing = view.hasFocus() ? linkBeingTyped(view) : null;
            let trigger: LinkTrigger | null = null;
            if (typing) {
              // A tag's options hang from its "#" (they don't move along as it is typed); a link's from the caret.
              const c = view.coordsAtPos(typing.kind === "tag" || typing.kind === "slash" ? typing.from : typing.to);
              trigger = { ...typing, caret: { left: c.left, top: c.top, bottom: c.bottom } };
            }
            const key = JSON.stringify(trigger);
            if (key === last) return;
            last = key;
            view.dom.dispatchEvent(new CustomEvent(LINK_TRIGGER, { bubbles: true, detail: trigger }));
          },
        };
      },
    }),
);

/** Dispatched on the editor's content after every change of its state (the bars show it). */
const EDITOR_STATE = "kubus-editor-state";

/** Tells the bars the editor's state changed (the selection, what is typed next, the text). */
const stateEvents = $prose(
  () =>
    new Plugin({
      view: () => ({
        update: (view, prev) => {
          if (view.state !== prev) view.dom.dispatchEvent(new CustomEvent(EDITOR_STATE, { bubbles: true }));
        },
      }),
    }),
);

/** Dispatched on the editor's content after every document change. */
const DOC_CHANGED = "kubus-doc-changed";

/** Dispatched on a link that was clicked; its detail is `{ href, mode }`. */
const OPEN_LINK = "kubus-open-link";

/**
 * Whether a click ends a text selection (a drag), which opens nothing. A Ctrl / Cmd click is never one: ProseMirror
 * answers it by selecting the clicked block (a node selection), yet it is the click that opens beside.
 */
const endsSelection = (view: EditorView, event: MouseEvent) => !view.state.selection.empty && !event.ctrlKey && !event.metaKey;

/** A plain click on a link opens it (a drag that selects text does not). */
const linkClick = $prose(
  () =>
    new Plugin({
      props: {
        handleDOMEvents: {
          click(view, event) {
            const a = (event.target as HTMLElement).closest?.("a");
            if (!a || !view.dom.contains(a) || endsSelection(view, event)) return false;
            event.preventDefault();
            // The component around the editor opens it (a page of the app needs its router).
            a.dispatchEvent(new CustomEvent(OPEN_LINK, { bubbles: true, detail: { href: a.getAttribute("href") ?? "", mode: openModeOf(event) } }));
            return true;
          },
        },
      },
    }),
);

/** The `#tags` of a document (domain/tags.ts) as decorations, each in its colour: not in code or a link's text. */
function tagDecorations(doc: ProseNode, index: TagIndex): DecorationSet {
  const decorations: Decoration[] = [];
  doc.descendants((node, pos) => {
    if (node.type.spec.code) return false;
    if (!node.isTextblock) return true;
    // The block's text, code and link text blanked out (a tag doesn't run into or out of them).
    let text = "";
    node.forEach((child) => {
      const skip = !child.isText || child.marks.some((m) => m.type.name === "link" || m.type.spec.code);
      text += skip ? " ".repeat(child.nodeSize) : child.text;
    });
    for (const m of text.matchAll(tagPattern())) {
      const from = pos + 1 + m.index;
      decorations.push(Decoration.inline(from, from + m[0].length, { class: `${tagClasses(tagColor(index, m[0]))} inline-tag--editor`, "data-tag": m[0] }));
    }
    return false;
  });
  return DecorationSet.create(doc, decorations);
}

/**
 * `#tags` look like tags here too, as in all rendered text: decorations only, the text stays as
 * typed (a tag is not Markdown syntax). A plain click on one searches for it, as a link opens.
 */
/** A transaction's meta: the tag index changed (the colours are drawn again). */
const TAG_INDEX_CHANGED = "kubus-tag-index";

const tags = (index: () => TagIndex) => $prose(
  () =>
    new Plugin<DecorationSet>({
      state: {
        init: (_, state) => tagDecorations(state.doc, index()),
        apply: (tr, set) => (tr.docChanged || tr.getMeta(TAG_INDEX_CHANGED) ? tagDecorations(tr.doc, index()) : set),
      },
      props: {
        decorations(state) {
          return this.getState(state);
        },
        handleDOMEvents: {
          click(view, event) {
            const tag = (event.target as HTMLElement).closest?.("[data-tag]");
            if (!tag || !view.dom.contains(tag) || endsSelection(view, event)) return false;
            event.preventDefault();
            const href = `#${tagSearchPath(tag.getAttribute("data-tag") ?? "")}`;
            tag.dispatchEvent(new CustomEvent(OPEN_LINK, { bubbles: true, detail: { href, mode: openModeOf(event) } }));
            return true;
          },
        },
      },
    }),
);

/**
 * Document range covered by the link mark rendered as `a`; null when it isn't a link (any more),
 * e.g. the editor redrew it while typing beside it.
 */
function linkRange(view: EditorView, a: HTMLElement) {
  if (!a.isConnected || !view.dom.contains(a)) return null;
  let at: number;
  try {
    at = view.posAtDOM(a, 0);
  } catch {
    return null;
  }
  const $pos = view.state.doc.resolve(at);
  const parent = $pos.parent;
  if (parent.childCount === 0) return null;
  const offsets: number[] = [];
  let offset = 0;
  parent.forEach((child) => {
    offsets.push(offset);
    offset += child.nodeSize;
  });
  const i = Math.min($pos.index(), parent.childCount - 1);
  const mark = parent.child(i).marks.find((m) => m.type.name === "link");
  if (!mark) return null;
  let first = i;
  let last = i;
  while (first > 0 && mark.isInSet(parent.child(first - 1).marks)) first--;
  while (last < parent.childCount - 1 && mark.isInSet(parent.child(last + 1).marks)) last++;
  const start = $pos.start();
  return { from: start + offsets[first], to: start + offsets[last] + parent.child(last).nodeSize, mark };
}

/**
 * Reports the markdown after every document change, synchronously. (Milkdown's
 * listener plugin debounces, so text typed right before saving could be lost.)
 */
function changes(onChange: (markdown: string) => void) {
  return $prose(
    (ctx) =>
      new Plugin({
        view: () => ({
          update: (view, prevState) => {
            if (view.state.doc.eq(prevState.doc)) return;
            onChange(ctx.get(serializerCtx)(view.state.doc));
            view.dom.dispatchEvent(new CustomEvent(DOC_CHANGED, { bubbles: true }));
          },
        }),
      }),
  );
}

/** Languages offered for code blocks: refractor's common bundle (what prism colors), by canonical name. */
const CODE_LANGUAGES: [string, string][] = [
  ["", "Plain text"],
  ["bash", "Bash / Shell"],
  ["c", "C"],
  ["cpp", "C++"],
  ["csharp", "C#"],
  ["css", "CSS"],
  ["diff", "Diff"],
  ["go", "Go"],
  ["graphql", "GraphQL"],
  ["markup", "HTML / XML"],
  ["ini", "INI"],
  ["java", "Java"],
  ["javascript", "JavaScript"],
  ["json", "JSON"],
  ["kotlin", "Kotlin"],
  ["lua", "Lua"],
  ["makefile", "Makefile"],
  ["markdown", "Markdown"],
  ["objectivec", "Objective-C"],
  ["perl", "Perl"],
  ["php", "PHP"],
  ["python", "Python"],
  ["r", "R"],
  ["ruby", "Ruby"],
  ["rust", "Rust"],
  ["scss", "SCSS"],
  ["sql", "SQL"],
  ["swift", "Swift"],
  ["typescript", "TypeScript"],
  ["yaml", "YAML"],
];

/**
 * Code blocks get a language select (Carbon inline select markup) in their top-right
 * corner, shown while hovering or editing that block and laid over the code so it adds
 * no height: the read-only view renders the same block without it. Changing it sets the
 * fence language, which prism uses to color the code.
 */
const codeBlockLanguage = $prose(
  () =>
    new Plugin({
      props: {
        // The block the caret is in is marked (styles.css shows its select there): focus stays on the editor's root, so
        // `:focus-within` never matches a block being typed in, and a touch screen has no hover.
        decorations: (state) => {
          const { $from } = state.selection;
          for (let d = $from.depth; d > 0; d--) {
            if ($from.node(d).type.name !== "code_block") continue;
            return DecorationSet.create(state.doc, [Decoration.node($from.before(d), $from.after(d), { class: "md-code-block--active" })]);
          }
          return null;
        },
        nodeViews: {
          code_block: (node, view, getPos) => {
            const dom = document.createElement("div");
            dom.className = "md-code-block";
            const pre = document.createElement("pre");
            const code = document.createElement("code");
            pre.append(code);

            const picker = document.createElement("div");
            picker.className = "md-code-block__language cds--select cds--select--inline";
            picker.contentEditable = "false";
            // Carbon's inline select markup: .cds--select--inline > --inline__wrapper > __wrapper > select.
            const inline = document.createElement("div");
            inline.className = "cds--select-input--inline__wrapper";
            const wrapper = document.createElement("div");
            wrapper.className = "cds--select-input__wrapper";
            const select = document.createElement("select");
            select.className = "cds--select-input";
            select.setAttribute("aria-label", "Code language");
            const languages = [...CODE_LANGUAGES];
            const current = String(node.attrs.language ?? "");
            if (current && !languages.some(([v]) => v === current)) languages.push([current, current]);
            for (const [value, label] of languages) select.add(new Option(label, value));
            select.value = current;
            select.addEventListener("change", () => {
              const pos = getPos();
              if (pos == null) return;
              view.dispatch(view.state.tr.setNodeMarkup(pos, undefined, { ...node.attrs, language: select.value }));
            });
            const chevron = document.createElementNS("http://www.w3.org/2000/svg", "svg");
            chevron.setAttribute("class", "cds--select__arrow");
            chevron.setAttribute("viewBox", "0 0 10 6");
            chevron.setAttribute("width", "10");
            chevron.setAttribute("height", "6");
            chevron.innerHTML = '<path d="M5 6 0 1 .7.3 5 4.6 9.3.3 10 1z"/>';
            wrapper.append(select, chevron);
            inline.append(wrapper);
            picker.append(inline);
            dom.append(picker, pre);

            return {
              dom,
              contentDOM: code,
              update(next) {
                if (next.type !== node.type) return false;
                node = next;
                select.value = String(next.attrs.language ?? "");
                return true;
              },
              stopEvent: (event) => picker.contains(event.target as Node),
              ignoreMutation: (mutation) => picker.contains(mutation.target),
            };
          },
        },
      },
    }),
);

/** Renders `files/<sha256>` image sources from the shared file URL cache (no blink when reopening). */
function storedImages(repo: Repository) {
  return $prose(
    () =>
      new Plugin({
        props: {
          nodeViews: {
            image: (node) => {
              const img = document.createElement("img");
              img.alt = node.attrs.alt ?? "";
              if (node.attrs.title) img.title = node.attrs.title;
              const fileId = fileIdFromSrc(node.attrs.src ?? "");
              const cached = fileId ? cachedFileUrl(fileId) : undefined;
              if (!fileId) img.src = node.attrs.src;
              else if (cached) img.src = cached;
              else fileUrl(repo, fileId).then((url) => url && (img.src = url));
              return { dom: img };
            },
          },
        },
      }),
  );
}

interface Props {
  label: ReactNode;
  value: string;
  onChange(markdown: string): void;
  /** Called for every stored image, so the item editor can release unsaved ones. */
  onFileStored?(fileId: string): void;
  /** Where the read-only view was clicked / what was selected: start editing with the caret or selection there. */
  start?: EditStart;
}

export function MarkdownEditor(props: Props) {
  return (
    <MilkdownProvider>
      <EditorChrome {...props} />
    </MilkdownProvider>
  );
}

/** Label, editor, link popover and link dialog. Lives inside MilkdownProvider. */
function EditorChrome(props: Props) {
  const labelId = useId();
  const [loading, getEditor] = useInstance();
  const [error, setError] = useState<string>();
  /**
   * The link being edited: its URL as typed, and where it is in the document (found when the dialog opens); `add`: a new
   * link over the selection, or (an empty one) written at the caret with its address as its text.
   */
  const [linkEdit, setLinkEdit] = useState<{ href: string; from: number; to: number; add?: boolean } | null>(null);
  const { repo } = useStore();
  /** Hovered link and its box relative to the .md-editor element (the popover's positioning context). */
  const [hovered, setHovered] = useState<{
    a: HTMLElement;
    box: { left: number; top: number; width: number; height: number };
  } | null>(null);
  const hideTimer = useRef<number>(undefined);
  const editorBox = useRef<HTMLDivElement>(null);
  const links = useLinks();
  const linksRef = useRef(links);
  linksRef.current = links;
  /** What last pointed into the editor: a touch screen has no hover, so a tap on a link shows its popover. */
  const pointerType = useRef("mouse");
  // A click on a link (see linkClick) opens it: a page of the app, or outside. A tap shows the link's
  // popover instead (its Open, Edit and Remove): a touch screen's emulated mouseover, which a mouse's
  // popover hangs on, doesn't come with every tap (iOS leaves it out while the editor takes the tap).
  useEffect(() => {
    const box = editorBox.current;
    if (!box) return;
    const onOpen = (e: Event) => {
      const a = e.target instanceof HTMLElement && e.target.tagName === "A" ? e.target : null;
      if (a && pointerType.current !== "mouse") {
        cancelHideRef.current();
        showLinkPopoverRef.current(a);
        return;
      }
      const { href, mode } = (e as CustomEvent<{ href: string; mode: OpenMode }>).detail;
      linksRef.current.open(href, mode).catch((err) => setError(errorMessage(err)));
    };
    box.addEventListener(OPEN_LINK, onOpen);
    return () => box.removeEventListener(OPEN_LINK, onOpen);
  }, []);
  // A local link being typed (linkTrigger): LinkPicker offers the pages it can point at.
  const [trigger, setTrigger] = useState<LinkTrigger | null>(null);
  useEffect(() => {
    const box = editorBox.current;
    if (!box) return;
    const onTrigger = (e: Event) => setTrigger((e as CustomEvent<LinkTrigger | null>).detail);
    const onBlur = (e: FocusEvent) => !box.contains(e.relatedTarget as Node | null) && setTrigger(null);
    box.addEventListener(LINK_TRIGGER, onTrigger);
    box.addEventListener("focusout", onBlur);
    return () => {
      box.removeEventListener(LINK_TRIGGER, onTrigger);
      box.removeEventListener("focusout", onBlur);
    };
  }, []);
  /** Writes the chosen page as an ordinary link, by id; the text typed so far, else the page's name, is what shows. */
  const pickLink = (target: LinkTarget, typing: LinkTrigger) => {
    withView((view) => {
      const type = view.state.schema.marks.link;
      if (!type || typing.to > view.state.doc.content.size) return;
      const text = typing.text || target.name || "Link";
      const tr = view.state.tr.replaceWith(typing.from, typing.to, view.state.schema.text(text, [type.create({ href: target.href })]));
      view.dispatch(tr.setStoredMarks([]));
    });
    setTrigger(null);
  };
  /** Writes the chosen tag over what was typed of it, a space after it unless one follows. */
  const pickTag = (tag: string, typing: LinkTrigger) => {
    withView((view) => {
      if (typing.to > view.state.doc.content.size) return;
      const next = view.state.doc.textBetween(typing.to, Math.min(typing.to + 1, view.state.doc.content.size), undefined, "￼");
      view.dispatch(view.state.tr.insertText(/^\s/.test(next) ? tag : `${tag} `, typing.from, typing.to));
    });
    setTrigger(null);
  };
  /** Inserts what was chosen in the `/` menu in place of the `/` and what was typed after it. */
  const imagePick = useRef<HTMLInputElement>(null);
  const imageAt = useRef<number | null>(null);
  const pickInsert = (option: InsertOption, typing: LinkTrigger) => {
    withView((view) => {
      if (typing.to > view.state.doc.content.size) return;
      const tr = insertChosen(view.state, option.kind, typing.from, typing.to);
      if (tr) view.dispatch(tr.setMeta(insertAsked, null));
      if (option.kind === "image") {
        imageAt.current = typing.from;
        imagePick.current?.click();
      }
    });
    setTrigger(null);
  };
  /** The image files picked for the `/` menu's Image: stored, and put where the `/` was. */
  const insertImages = async (files: FileList | null) => {
    const at = imageAt.current;
    imageAt.current = null;
    for (const file of Array.from(files ?? [])) {
      if (!IMAGE_TYPES.includes(file.type)) continue;
      try {
        const fileId = await storeImageFile(repo, file);
        props.onFileStored?.(fileId);
        withView((view) => {
          const node = view.state.schema.nodes.image.createAndFill({ src: fileSrc(fileId), alt: file.name });
          if (!node) return;
          const pos = at !== null && at <= view.state.doc.content.size ? at : view.state.selection.from;
          view.dispatch(view.state.tr.insert(pos, node));
        });
      } catch (e) {
        setError(errorMessage(e));
      }
    }
  };
  // A link typed or pasted by name is stored by id as soon as it names a page (a rename then breaks
  // nothing). Each href is tried once: one that names nothing (yet) stays as written.
  const tried = useRef(new Set<string>());
  const getEditorRef = useRef(getEditor);
  getEditorRef.current = getEditor;
  useEffect(() => {
    const box = editorBox.current;
    if (!box) return;
    const rewrite = async () => {
      const view = getEditorRef.current()?.action((ctx: Ctx) => ctx.get(editorViewCtx));
      const type = view?.state.schema.marks.link;
      if (!view || !type) return;
      const names = new Set<string>();
      view.state.doc.descendants((node) => {
        for (const m of node.marks) {
          const href = m.type === type ? String(m.attrs.href ?? "") : "";
          if (href && !tried.current.has(href) && parseNameLink(href)) names.add(href);
        }
      });
      for (const href of names) {
        tried.current.add(href);
        const stored = await linksRef.current.toStored(href);
        if (stored === href || !view.dom.isConnected) continue;
        const tr = view.state.tr;
        view.state.doc.descendants((node, pos) => {
          const mark = node.marks.find((m) => m.type === type && m.attrs.href === href);
          if (mark) tr.removeMark(pos, pos + node.nodeSize, mark).addMark(pos, pos + node.nodeSize, type.create({ ...mark.attrs, href: stored }));
        });
        // A dispatch drops the stored marks (the link typed just now is not to go on with the next letter).
        if (view.state.storedMarks) tr.setStoredMarks(view.state.storedMarks);
        if (tr.docChanged || tr.steps.length) view.dispatch(tr);
      }
    };
    const onChanged = () => void rewrite().catch(() => {});
    box.addEventListener(DOC_CHANGED, onChanged);
    return () => box.removeEventListener(DOC_CHANGED, onChanged);
  }, []);
  /** The hovered link as shown: a page of the app by name (stored by id), else as it is. */
  const [hoveredShown, setHoveredShown] = useState("");
  const hoveredRaw = hovered?.a.getAttribute("href") ?? "";
  useEffect(() => {
    setHoveredShown(hoveredRaw);
    let current = true;
    links.toShown(hoveredRaw).then((s) => current && setHoveredShown(s));
    return () => {
      current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hoveredRaw]);
  /**
   * The table cell under the pointer: its table and row / column, for the row and column
   * handles (shown at its row's left edge and its column's top edge). Kept while the pointer
   * moves from the cell to a handle, gone when it leaves the editor.
   */
  const [cell, setCell] = useState<{ table: HTMLTableElement; row: number; col: number; kind: "row" | "col" } | null>(null);
  /** The handle whose menu is open (its row or column is selected meanwhile). */
  const [menu, setMenu] = useState<"row" | "col" | null>(null);
  /**
   * One handle at a time, by where the pointer is: in the first column (or the margin left of
   * the table) the row handle of its row; in the header row (or just above the table) the
   * column handle of its column; in the top-left cell whichever edge is nearer; elsewhere none.
   */
  const trackPointer = (x: number, y: number) => {
    if (menu) return;
    const margin = 20; // the handles' room outside the table, plus a little
    let found: typeof cell = null;
    for (const table of editorBox.current?.querySelectorAll<HTMLTableElement>(".md-editor__content table") ?? []) {
      const t = table.getBoundingClientRect();
      if (x < t.left - margin || x > t.right || y < t.top - margin || y > t.bottom) continue;
      const rows = [...table.rows];
      const head = rows[0]?.cells ?? [];
      const row = rows.findIndex((r) => {
        const b = r.getBoundingClientRect();
        return y >= b.top && y <= b.bottom;
      });
      const col = [...head].findIndex((c) => {
        const b = c.getBoundingClientRect();
        return x >= b.left && x <= b.right;
      });
      const first = head[0]?.getBoundingClientRect();
      const header = rows[0]?.getBoundingClientRect();
      const nearLeft = row >= 0 && !!first && x <= first.right;
      const nearTop = col >= 0 && !!header && y <= header.bottom;
      if (nearLeft && (!nearTop || x - t.left <= y - t.top)) found = { table, row, col: Math.max(col, 0), kind: "row" };
      else if (nearTop) found = { table, row: Math.max(row, 0), col, kind: "col" };
      break;
    }
    if (found?.table !== cell?.table || found?.row !== cell?.row || found?.col !== cell?.col || found?.kind !== cell?.kind) setCell(found);
  };
  // A click anywhere but the open menu (or its handle) closes it; so does Escape (only it: not the editor around it).
  useEffect(() => {
    if (!menu) return;
    const onPointerDown = (e: PointerEvent) => {
      if (!(e.target as HTMLElement).closest(".md-table-handle")) setMenu(null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      setMenu(null);
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("keydown", onKey, true);
    };
  }, [menu]);
  /**
   * Opens a handle's menu, selecting its row or column in the editor (what the actions apply to): with Shift, from the
   * selected ones on to it; the rows or columns already selected stay so when it is one of them (all of them go).
   */
  const openMenu = (kind: "row" | "col", extend: boolean) => {
    if (loading || !cell) return;
    const el = cell.table.rows[cell.row]?.cells[cell.col];
    if (!el) return;
    getEditor().action((ctx: Ctx) => {
      const view = ctx.get(editorViewCtx);
      const pos = view.posAtDOM(el, 0);
      const sel = view.state.selection;
      const index = kind === "row" ? cell.row : cell.col;
      const lines = sel instanceof CellSelection && (kind === "row" ? sel.isRowSelection() : sel.isColSelection());
      if (lines && isInTable(view.state)) {
        const rect = selectedRect(view.state);
        const [first, end] = kind === "row" ? [rect.top, rect.bottom] : [rect.left, rect.right];
        if (extend) {
          const $cell = cellAround(view.state.doc.resolve(pos));
          if (!$cell) return;
          const next = kind === "row" ? CellSelection.rowSelection(sel.$anchorCell, $cell) : CellSelection.colSelection(sel.$anchorCell, $cell);
          view.dispatch(view.state.tr.setSelection(next));
        } else if (index < first || index >= end) callCommand(kind === "row" ? selectRowCommand.key : selectColCommand.key, { index, pos })(ctx);
      } else callCommand(kind === "row" ? selectRowCommand.key : selectColCommand.key, { index, pos })(ctx);
      view.focus();
    });
    setMenu(kind);
  };
  /** The table's menu closed: the table may have changed, so the handles go. */
  const menuDone = () => {
    setMenu(null);
    setCell(null);
  };
  /** The editor's view now (null while it loads, and once it is gone: Milkdown throws for a view it no longer has). */
  const viewNow = (): EditorView | null => {
    if (loading) return null;
    try {
      return getEditor()?.action((ctx: Ctx) => ctx.get(editorViewCtx)) ?? null;
    } catch {
      return null;
    }
  };

  /** Runs a function against the editor view and returns focus to the editor. */
  const withView = (fn: (view: EditorView) => void) => {
    if (loading) return;
    getEditor().action((ctx: Ctx) => {
      const view = ctx.get(editorViewCtx);
      fn(view);
      view.focus();
    });
  };

  // Once the editor exists, put the caret (or the selection) where it was in the view:
  // view and editor lay text out identically, so the same screen points hit the same text.
  const startApplied = useRef(false);
  useEffect(() => {
    const start = props.start;
    if (loading || startApplied.current) return;
    if (!start) return letGoOfKeyboard();
    startApplied.current = true;
    // The keyboard held since the tap (platform/holdKeyboard.ts) moves to the editor with its focus.
    window.setTimeout(letGoOfKeyboard, 0);
    const typed = heldText();
    withView((view) => {
      placeAtStart(view, start);
      if (typed) view.dispatch(view.state.tr.insertText(typed));
    });
    function placeAtStart(view: EditorView, start: EditStart) {
      const posAt = (p: { x: number; y: number }) => view.posAtCoords({ left: p.x, top: p.y })?.pos;
      const { doc } = view.state;
      if (start.selection) {
        const from = posAt(start.selection.from);
        const to = posAt(start.selection.to);
        if (from != null && to != null) {
          view.dispatch(view.state.tr.setSelection(TextSelection.between(doc.resolve(Math.min(from, to)), doc.resolve(Math.max(from, to)))));
          return;
        }
      }
      const pos = posAt(start.point) ?? doc.content.size;
      view.dispatch(view.state.tr.setSelection(TextSelection.near(doc.resolve(pos))));
    }
  });

  // Link hover popover: stays open while the pointer is on the link or the popover.
  const cancelHide = () => window.clearTimeout(hideTimer.current);
  const scheduleHide = () => {
    cancelHide();
    hideTimer.current = window.setTimeout(() => setHovered(null), 250);
  };
  useEffect(() => () => window.clearTimeout(hideTimer.current), []);
  // Shown by a tap, the popover goes with a tap anywhere but it or its link (a touch sends no mouseout).
  useEffect(() => {
    if (!hovered) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement;
      if (e.pointerType === "mouse" || hovered.a.contains(target) || target.closest(".md-link-popover")) return;
      setHovered(null);
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    return () => document.removeEventListener("pointerdown", onPointerDown, true);
  }, [hovered]);

  function showLinkPopover(a: HTMLElement) {
    const container = editorBox.current;
    if (!container) return;
    const outer = container.getBoundingClientRect();
    const r = a.getBoundingClientRect();
    setHovered({ a, box: { left: r.left - outer.left, top: r.top - outer.top, width: r.width, height: r.height } });
  }

  const showLinkPopoverRef = useRef(showLinkPopover);
  showLinkPopoverRef.current = showLinkPopover;
  const cancelHideRef = useRef(cancelHide);
  cancelHideRef.current = cancelHide;

  /** Where the link rendered as `a` is in the document, read now (null when it is gone). */
  function linkAt(a: HTMLElement): { from: number; to: number } | null {
    if (loading) return null;
    let found: { from: number; to: number } | null = null;
    getEditor().action((ctx: Ctx) => {
      const range = linkRange(ctx.get(editorViewCtx), a);
      if (range) found = { from: range.from, to: range.to };
    });
    return found;
  }

  /** Sets a link's address over `from`..`to`; an empty range: a new link there, `text` (its address as typed) showing. */
  function applyLink(href: string, from: number, to: number, text: string) {
    withView((view) => {
      const type = view.state.schema.marks.link;
      if (!type || to > view.state.doc.content.size) return;
      if (from === to) {
        const tr = view.state.tr.insert(from, view.state.schema.text(text, [type.create({ href })]));
        view.dispatch(tr.setStoredMarks([]).setSelection(TextSelection.create(tr.doc, from + text.length)));
        return;
      }
      view.dispatch(view.state.tr.removeMark(from, to, type).addMark(from, to, type.create({ href })));
    });
  }

  /** The bar's Link (and Ctrl+K): the link at the caret or over the selection edited, else one added over the selection or at the caret. */
  const startLink = () =>
    withView((view) => {
      const { state } = view;
      const type = state.schema.marks.link;
      if (!type) return;
      const { from, to, empty, $from } = state.selection;
      const stretch = markActive(state, "link") || (empty && type.isInSet($from.marks())) ? markStretch($from, type) : null;
      if (stretch) {
        const href = String(type.isInSet(state.doc.resolve(Math.min(stretch.from + 1, stretch.to)).marks())?.attrs.href ?? "");
        setLinkEdit({ href, ...stretch });
        void links.toShown(href).then((shown) => setLinkEdit((d) => (d && d.from === stretch.from && d.href === href ? { ...d, href: shown } : d)));
        return;
      }
      setLinkEdit({ href: "", from, to: empty ? from : to, add: true });
    });
  const startLinkRef = useRef(startLink);
  startLinkRef.current = startLink;
  useEffect(() => {
    const box = editorBox.current;
    if (!box) return;
    const on = () => startLinkRef.current();
    box.addEventListener(LINK_SHORTCUT, on);
    return () => box.removeEventListener(LINK_SHORTCUT, on);
  }, []);
  /** How often Insert was pressed. */
  const inserts = useRef(0);
  /** The bar's Insert: the `/` menu at the caret (a selection stays text: at its end). */
  const startInsert = () =>
    withView((view) => {
      view.focus();
      const { to } = view.state.selection;
      const tr = view.state.tr.setSelection(TextSelection.near(view.state.doc.resolve(to), -1));
      view.dispatch(tr.setMeta(insertAsked, { from: tr.selection.from, asked: ++inserts.current }));
    });
  const barHooks: BarHooks = { onLink: startLink, onInsert: startInsert };

  function removeLink(target: HTMLElement) {
    withView((view) => {
      const range = linkRange(view, target);
      if (range) view.dispatch(view.state.tr.removeMark(range.from, range.to, range.mark.type));
    });
  }


  return (
    <div className="cds--form-item md-field">
      <FormLabel id={labelId}>{props.label}</FormLabel>
      <div
        ref={editorBox}
        className="md-editor"
        // Its links open through linkClick (the same Ctrl = beside rule), not the workspace's link handler.
        data-own-click
        onMouseLeave={() => !menu && setCell(null)}
        onMouseMove={(e) => trackPointer(e.clientX, e.clientY)}
        onPointerOverCapture={(e) => (pointerType.current = e.pointerType)}
        onPointerDownCapture={(e) => (pointerType.current = e.pointerType)}
        onMouseOver={(e) => {
          const a = (e.target as HTMLElement).closest<HTMLElement>(".md-editor__content a");
          // A touch's emulated hover is left alone: its tap shows the popover (see OPEN_LINK above).
          if (!a || pointerType.current !== "mouse") return;
          cancelHide();
          if (hovered?.a !== a) showLinkPopover(a);
        }}
        onMouseOut={(e) => {
          if (pointerType.current === "mouse" && (e.target as HTMLElement).closest(".md-editor__content a")) scheduleHide();
        }}
      >
        <EditorSurface {...props} labelId={labelId} onError={setError} />

        {cell?.table.isConnected && editorBox.current && (() => {
          // The handles sit just outside the table: the row's left of its row, the column's above
          // its column, each centred on it. Small (1rem by 1.5rem, see .md-table-handle).
          const outer = editorBox.current.getBoundingClientRect();
          const t = cell.table.getBoundingClientRect();
          const r = cell.table.rows[cell.row]?.getBoundingClientRect();
          const c = cell.table.rows[cell.row]?.cells[cell.col]?.getBoundingClientRect();
          if (!r || !c) return null;
          // The handle's short and long side (as in styles.css): 1rem by 1.5rem, on touch screens
          // 1.5rem by 2rem.
          const coarse = matchMedia("(pointer: coarse)").matches;
          const thin = coarse ? 24 : 16;
          const long = coarse ? 32 : 24;
          const handle = (kind: "row" | "col", left: number, top: number) => (
            <div className={`md-table-handle md-table-handle--${kind}`} style={{ left, top }} onMouseDown={(e) => e.preventDefault()}>
              <Popover open={menu === kind} align={kind === "row" ? "right-start" : "bottom-start"} autoAlign>
                <IconButton
                  autoAlign
                  kind="ghost"
                  size="xs"
                  align={kind === "row" ? "left" : "top"}
                  label={kind === "row" ? "Row" : "Column"}
                  isSelected={menu === kind}
                  onClick={(e) => (menu === kind ? setMenu(null) : openMenu(kind, e.shiftKey))}
                >
                  {kind === "row" ? <OverflowMenuVertical /> : <OverflowMenuHorizontal />}
                </IconButton>
                <PopoverContent>{menu === kind && (() => {
                  const view = viewNow();
                  return view && isInTable(view.state) ? <MenuList items={tableItems(view, kind)} onDone={menuDone} /> : null;
                })()}</PopoverContent>
              </Popover>
            </div>
          );
          return (
            <>
              {/* Row: centred between the editor's left edge line (3px) and the table; column: its
                  dots just above the table's top border. */}
              {cell.kind === "row"
                ? handle("row", (3 + t.left - outer.left) / 2 - thin / 2, r.top - outer.top + (r.height - long) / 2)
                : handle("col", c.left - outer.left + (c.width - long) / 2, t.top - outer.top - thin + 2)}
            </>
          );
        })()}

        <LinkPicker box={editorBox} trigger={trigger?.kind ? null : trigger} onPick={pickLink} />
        <TagPicker box={editorBox} trigger={trigger?.kind === "tag" ? trigger : null} onPick={pickTag} />
        <SlashMenu box={editorBox} trigger={trigger?.kind === "slash" ? trigger : null} onPick={pickInsert} />
        {!loading && <FormatBars box={editorBox} getView={viewNow} hooks={barHooks} />}
        <input ref={imagePick} type="file" accept={IMAGE_TYPES.join(",")} multiple hidden onChange={(e) => {
          void insertImages(e.target.files);
          e.target.value = "";
        }} />

        {hovered && (
          // Positioned box exactly over the link; the Carbon Popover anchors to it.
          <div className="md-link-popover" style={hovered.box} onMouseEnter={cancelHide} onMouseLeave={scheduleHide}>
            <Popover autoAlign open align="bottom-start" caret highContrast className="md-link-popover__popover">
              <span className="md-link-popover__anchor" />
              <PopoverContent>
                {/* Own wrapper: Carbon's .cds--popover-content rules would override layout set on it. */}
                <div className="md-link-popover__content">
                  <span className="md-link-popover__href" title={hoveredShown}>
                    {hoveredShown}
                  </span>
                  <IconButton autoAlign label="Open link" kind="ghost" size="sm" align="bottom" onClick={() => links.open(hoveredRaw).catch((err) => setError(errorMessage(err)))}>
                    <Launch />
                  </IconButton>
                  <IconButton autoAlign
                    label="Edit link"
                    kind="ghost"
                    size="sm"
                    align="bottom"
                    onClick={() => {
                      const range = linkAt(hovered.a);
                      if (range) setLinkEdit({ href: hoveredShown, ...range });
                      setHovered(null);
                    }}
                  >
                    <Edit />
                  </IconButton>
                  <IconButton autoAlign
                    label="Remove link"
                    kind="ghost"
                    size="sm"
                    align="bottom"
                    onClick={() => {
                      removeLink(hovered.a);
                      setHovered(null);
                    }}
                  >
                    <Unlink />
                  </IconButton>
                </div>
              </PopoverContent>
            </Popover>
          </div>
        )}
      </div>

      {/* Only while editing a link (ShownDialog): mounted, it measured itself on every keystroke in the editor. */}
      <ShownDialog shown={linkEdit !== null}>
        {(open) => (
          <Modal
            open={open}
            size="xs"
            modalHeading={linkEdit?.add ? "Add link" : "Edit link"}
            primaryButtonText="Apply"
            secondaryButtonText="Cancel"
            primaryButtonDisabled={!linkEdit?.href.trim()}
            onRequestClose={() => setLinkEdit(null)}
            onRequestSubmit={() => {
              // A page of the app typed by name is stored by id.
              if (linkEdit) {
                const { href, from, to } = linkEdit;
                links.toStored(href.trim()).then((stored) => applyLink(stored, from, to, href.trim()));
              }
              setLinkEdit(null);
            }}
          >
            <LinkTargetInput
              id={`${labelId}-href`}
              primaryFocus
              value={linkEdit?.href ?? ""}
              onChange={(href) => setLinkEdit((d) => (d ? { ...d, href } : d))}
              toShown={links.toShown}
            />
          </Modal>
        )}
      </ShownDialog>

      {error && <InlineNotification kind="error" lowContrast title={error} onClose={() => setError(undefined)} />}
    </div>
  );
}

/** How long the caret rests at the edge of styled text before the bar shows over it (with a mouse). */
const EDGE_REST_MS = 700;

/**
 * The format bar (MarkdownToolbar) while the editor has focus: on a touch screen on top of the keyboard; with a mouse
 * over a selection (once it is made: not while dragging), or over the caret resting at the edge of styled text, which
 * shows what is typed there (B selected: bold). Drawn again on every change of the editor's state.
 */
function FormatBars({ box, getView, hooks }: { box: RefObject<HTMLDivElement | null>; getView(): EditorView | null; hooks: BarHooks }) {
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  const [focused, setFocused] = useState(false);
  const [touch, setTouch] = useState(() => matchMedia("(hover: none) and (pointer: coarse)").matches);
  const [dragging, setDragging] = useState(false);
  const [restingAt, setRestingAt] = useState<number | null>(null);
  const latest = useRef(getView);
  latest.current = getView;
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    let rest: number | undefined;
    const onState = () => {
      redraw();
      window.clearTimeout(rest);
      setRestingAt(null);
      const view = latest.current();
      const sel = view?.state.selection;
      if (!view || !sel?.empty || !edgeAt(view.state, sel.from)) return;
      const at = sel.from;
      rest = window.setTimeout(() => setRestingAt(at), EDGE_REST_MS);
    };
    const focus = () => setFocused(!!latest.current()?.hasFocus());
    const onFocusOut = () => window.setTimeout(focus, 0);
    const onDown = (e: PointerEvent) => {
      setTouch(e.pointerType !== "mouse");
      if (e.pointerType === "mouse" && (e.target as HTMLElement).closest(".md-editor__content")) setDragging(true);
    };
    const onUp = () => setDragging(false);
    el.addEventListener(EDITOR_STATE, onState);
    el.addEventListener("focusin", focus);
    el.addEventListener("focusout", onFocusOut);
    el.addEventListener("pointerdown", onDown, true);
    document.addEventListener("pointerup", onUp, true);
    return () => {
      window.clearTimeout(rest);
      el.removeEventListener(EDITOR_STATE, onState);
      el.removeEventListener("focusin", focus);
      el.removeEventListener("focusout", onFocusOut);
      el.removeEventListener("pointerdown", onDown, true);
      document.removeEventListener("pointerup", onUp, true);
    };
  }, [box]);
  const view = getView();
  if (!view || !focused || !box.current) return null;
  if (touch) return <KeyboardBar view={view} hooks={hooks} />;
  const sel = view.state.selection;
  if (dragging || sel instanceof CellSelection) return null;
  const selected = !sel.empty && sel instanceof TextSelection;
  if (!selected && restingAt !== sel.from) return null;
  return <SelectionBar view={view} box={box.current} at={sel.from} hooks={hooks} />;
}

function EditorSurface({
  value,
  onChange,
  onFileStored,
  onError,
  labelId,
}: Props & { labelId: string; onError(message: string): void }) {
  const { repo } = useStore();
  // The tags' colours (the tag index): drawn again when it changes.
  const tagIndex = useTags().index;
  const tagIndexRef = useRef(tagIndex);
  tagIndexRef.current = tagIndex;
  const callbacks = useRef({ onChange, onFileStored, onError });
  useEffect(() => {
    callbacks.current = { onChange, onFileStored, onError };
  }, [onChange, onFileStored, onError]);

  // Pasted or dropped image files go to the file store, not into the markdown as base64.
  const uploader: Uploader = async (files, schema) => {
    const nodes: ProseNode[] = [];
    for (const file of Array.from(files)) {
      if (!IMAGE_TYPES.includes(file.type)) continue;
      try {
        const fileId = await storeImageFile(repo, file);
        callbacks.current.onFileStored?.(fileId);
        const node = schema.nodes.image.createAndFill({ src: fileSrc(fileId), alt: file.name });
        if (node) nodes.push(node);
      } catch (e) {
        callbacks.current.onError(errorMessage(e));
      }
    }
    return nodes;
  };

  // Uncontrolled: `value` seeds the editor once; changes flow out via onChange.
  const editor = useEditor(
    (root) =>
      Editor.make()
        .config((ctx) => {
          ctx.set(rootCtx, root);
          ctx.set(defaultValueCtx, value);
          ctx.update(editorViewOptionsCtx, (prev) => ({
            ...prev,
            attributes: {
              class: "md-editor__content",
              role: "textbox",
              "aria-multiline": "true",
              "aria-labelledby": labelId,
              spellcheck: "false",
            },
          }));
          ctx.update(uploadConfig.key, (prev) => ({ ...prev, uploader }));
        })
        .use(commonmark)
        .use(gfm)
        .use(markdownMath)
        .use(markdownKeys)
        .use(markdownEdges)
        .use(stateEvents)
        .use(caretInText)
        .use(taskToggle)
        .use(tabAddsRow)
        .use(linkInputRule)
        .use(linkClick)
        .use(insertRequest)
        .use(linkTrigger)
        .use(tags(() => tagIndexRef.current))
        .use(storedImages(repo))
        .use(codeBlockLanguage)
        .use(changes((markdown) => callbacks.current.onChange(markdown)))
        .use(prism)
        .use(upload)
        .use(history)
        .use(clipboard),
    [],
  );
  useEffect(() => {
    if (editor.loading) return;
    editor.get()?.action((ctx) => {
      const view = ctx.get(editorViewCtx);
      view.dispatch(view.state.tr.setMeta(TAG_INDEX_CHANGED, true));
    });
  }, [tagIndex]); // eslint-disable-line react-hooks/exhaustive-deps

  return <Milkdown />;
}
