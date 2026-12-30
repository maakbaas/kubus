import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useStore } from "../app/store";
import { editableField, type FieldDef, type FieldValue } from "../domain/model";
import type { EditStart } from "./editStart";
import { FieldInput, parseInputValue, toInputValue, type InputValue } from "./FieldInput";
import { onPress } from "../platform/pressOutside";
import { errorMessage } from "./useConfirm";
import type { RefOptions } from "./useReferenceOptions";

// Edits one field in place, wherever its read-only value is shown (item page, table cell).
// No buttons: Enter / Ctrl+Enter or clicking outside saves, Escape cancels.

interface FieldEditorProps {
  field: FieldDef;
  value: FieldValue;
  refs: RefOptions;
  start?: EditStart;
  /** Table cells: compact input (small, hidden label). */
  compact?: boolean;
  /** Element id prefix (see FieldInput). */
  idPrefix?: string;
  onSave(value: FieldValue): Promise<void>;
  onCancel(): void;
}

/**
 * The field's normal form input, edited in place. Enter (Ctrl/Cmd+Enter in markdown) or
 * clicking outside saves; Escape cancels.
 */
export function FieldEditor({ field: fieldDef, value, refs, start, compact, idPrefix, onSave, onCancel }: FieldEditorProps) {
  const { repo, collections } = useStore();
  // An AI field is edited as the text, number or Markdown it holds.
  const field = useMemo(() => editableField(fieldDef), [fieldDef]);
  const [raw, setRaw] = useState<InputValue>(() => toInputValue(field.kind, value));
  const [error, setError] = useState<string>();
  const box = useRef<HTMLDivElement>(null);
  // Hold the read-only field's height until the editor has rendered its content: otherwise
  // the page briefly gets shorter and the browser scrolls up (long markdown fields).
  const [holdHeight, setHoldHeight] = useState(start?.fieldHeight);
  // WebKit may lay the page out between the value's removal and this editor's insertion: a long field gone, the page was too
  // short for its scroll and jumped to the top, and the caret went into other text than was tapped. Put back before it shows.
  useLayoutEffect(() => {
    const at = start?.scrolled;
    if (at && at.box.scrollTop < at.top - 1) at.box.scrollTop = at.top;
    // Only once, as it takes the value's place.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (!holdHeight) return;
    // Release once the input itself is as tall as the field was (its content has rendered);
    // fall back after a moment in case the edited content is shorter. Not for what stands in for an input still
    // loading (`data-loading`, the Markdown editor's first time): it is as tall, and the editor after it starts empty.
    const release = () => setHoldHeight(undefined);
    const el = box.current;
    let timer: number | undefined;
    let inner: Element | null = null;
    const sizes = new ResizeObserver(() => {
      if (inner && inner.getBoundingClientRect().height >= holdHeight - 2) release();
    });
    const watch = () => {
      const now = el?.firstElementChild ?? null;
      if (now === inner || now?.hasAttribute("data-loading")) return;
      sizes.disconnect();
      inner = now;
      if (!inner) return;
      sizes.observe(inner);
      window.clearTimeout(timer);
      timer = window.setTimeout(release, 1500);
    };
    const swaps = new MutationObserver(watch);
    if (el) swaps.observe(el, { childList: true });
    watch();
    return () => {
      window.clearTimeout(timer);
      sizes.disconnect();
      swaps.disconnect();
    };
  }, [holdHeight]);
  // Latest raw value for key/click handlers that run in the same event as an input's onChange.
  const latest = useRef(raw);
  const saving = useRef(false);

  // Images are stored when picked; release this edit's uploads when it ends (saved ones are kept).
  const uploads = useRef(new Set<string>());
  useEffect(() => {
    const pending = uploads.current;
    return () => {
      if (pending.size > 0) repo.releaseFiles([...pending]).catch((e) => console.error("Releasing files failed", e));
    };
  }, [repo]);

  // Focus the input so typing can start right away. First at once, in the layout effect: that
  // still runs inside the tap that opened the editor, and iOS only focuses a field (and shows
  // the keyboard) from within a user gesture; a focus from a timer is ignored there. The
  // markdown editor creates its editable area asynchronously, so then retry briefly until it exists.
  useLayoutEffect(() => {
    if (field.kind === "markdown" && start) return; // the markdown editor places caret/selection itself
    const focusInput = () => {
      // The first text input (not a checklist's checkbox).
      const target = box.current?.querySelector<HTMLElement>(
        "input:not([type=hidden], [type=checkbox]), textarea, [contenteditable=true], [contenteditable=plaintext-only]",
      );
      if (!target) return false;
      if (document.activeElement !== target) target.focus();
      // Single-line text inputs (strings, dates, references) show the same text as the view, so
      // the view's caret/selection maps 1:1. Number inputs can't take a selection.
      const text = (target instanceof HTMLInputElement && target.type === "text") || target instanceof HTMLTextAreaElement;
      if (start?.range && text) {
        const end = (target as HTMLInputElement | HTMLTextAreaElement).value.length;
        (target as HTMLInputElement | HTMLTextAreaElement).setSelectionRange(Math.min(start.range.start, end), Math.min(start.range.end, end));
      }
      return true;
    };
    if (focusInput()) return;
    let tries = 0;
    const t = window.setInterval(() => {
      if (focusInput() || ++tries > 20) window.clearInterval(t);
    }, 50);
    return () => window.clearInterval(t);
  }, [field.kind, start]);

  async function save() {
    if (saving.current) return;
    const parsed = parseInputValue(field.kind, latest.current);
    if ("error" in parsed) return setError(parsed.error);
    saving.current = true;
    try {
      await onSave(parsed.value);
    } catch (e) {
      setError(errorMessage(e));
      saving.current = false;
    }
  }
  const saveRef = useRef(save);
  saveRef.current = save;

  // No buttons (they would push the content below down): clicking outside the field saves (a touch: once it is a tap, onPress).
  // Clicks in its floating parts (date calendar, dropdown menus, link dialog, the Markdown editor's keyboard bar) don't count.
  useEffect(
    () =>
      onPress((target) => {
        if (box.current?.contains(target)) return;
        if (target.closest(".flatpickr-calendar, .cds--popover, .cds--modal, [role=listbox], .md-bar")) return;
        saveRef.current();
      }),
    [],
  );

  // Keys are caught on the document in the capture phase: some inputs (e.g. Carbon's date
  // picker) stop Enter from bubbling. Enter saves (Ctrl/Cmd+Enter in markdown, where Enter
  // is a new line; multi-selects use Enter to pick); the save runs after the event so an
  // input can apply the key first (a combobox selecting its highlighted item). Escape
  // cancels, unless it is closing an open calendar or dropdown. Keys in dialogs are left alone.
  const cancelRef = useRef(onCancel);
  cancelRef.current = onCancel;
  useEffect(() => {
    const onKeyDown = (e: globalThis.KeyboardEvent) => {
      const target = e.target as HTMLElement;
      const inField = box.current?.contains(target) || target === document.body || !!target.closest(".flatpickr-calendar");
      if (!inField) return;
      // A dialog's keys are its own (the Markdown editor's Edit link: Escape closes it, or its list).
      if (target.closest(".cds--modal")) return;
      // A list's rows handle these themselves: Enter adds an item, Escape removes an empty one.
      const listRow = target.closest("[data-list-row]");
      if (e.key === "Escape" && target.closest("[data-list-row-removable]")) return;
      if (e.key === "Enter" && listRow && !e.ctrlKey && !e.metaKey) return;
      if (e.key === "Escape") {
        // An open menu or calendar takes the Escape. Not the label's collapse caret: it is
        // "expanded" whenever the field is shown, and would keep Escape from ever cancelling.
        // (The Markdown editor's link picker, open while `data-link-picker` is set, and its bar's menus take it too.)
        const popupOpen =
          !!document.querySelector(".flatpickr-calendar.open") ||
          !!box.current?.querySelector("[aria-expanded=true]:not(.collapse-caret *), [data-link-picker]") ||
          // The Markdown editor's format bar menus (the keyboard bar's are outside the field).
          !!document.querySelector(".md-bar-menu");
        if (popupOpen) return;
        e.preventDefault();
        cancelRef.current();
      } else if (e.key === "Enter") {
        const modified = e.ctrlKey || e.metaKey;
        // Multi-line sources (markdown, HTML): Enter is a new line, Ctrl/Cmd+Enter saves.
        const multiline = field.kind === "markdown" || field.kind === "html";
        if (modified && multiline) {
          // Don't let the editor also handle it (new line / hard break).
          e.preventDefault();
          e.stopPropagation();
        }
        const plainEnterSaves = !multiline && field.kind !== "item_list";
        if (modified || plainEnterSaves) window.setTimeout(() => saveRef.current(), 0);
      }
    };
    document.addEventListener("keydown", onKeyDown, true);
    return () => document.removeEventListener("keydown", onKeyDown, true);
  }, [field.kind]);

  return (
    <div
      ref={box}
      className={compact ? "field-editor field-editor--compact" : "field-editor"}
      style={holdHeight ? { minHeight: holdHeight } : undefined}
      title={field.kind === "markdown" || field.kind === "html" ? "Ctrl+Enter or click outside to save, Esc to cancel" : "Enter to save, Esc to cancel"}
    >
      <FieldInput
        field={field}
        value={raw}
        error={error}
        options={field.targetCollectionId ? refs[field.targetCollectionId] : undefined}
        target={collections.find((t) => t.id === field.targetCollectionId)}
        onChange={(v) => {
          latest.current = v;
          setRaw(v);
          setError(undefined);
        }}
        onFileStored={(fileId) => uploads.current.add(fileId)}
        start={start}
        compact={compact}
        multiline={start?.wrapped}
        idPrefix={idPrefix}
      />
    </div>
  );
}
