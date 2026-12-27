"use client";

import { fieldHtml, fieldTitle, linkAddress, type FieldValues } from "@aven/client/display";
import type { TemplateField } from "@aven/contracts";
import {
  Button,
  cn,
  formatShortcut,
  InputDialog,
  Menu,
  MenuContent,
  MenuItem,
  MenuTrigger,
  Tooltip,
} from "@monorise-team/ui";
import { Image } from "@tiptap/extension-image";
import { Placeholder } from "@tiptap/extensions";
import { EditorContent, useEditor, useEditorState, type Editor } from "@tiptap/react";
import { StarterKit } from "@tiptap/starter-kit";
import {
  Bold,
  Braces,
  Code,
  Heading1,
  Heading2,
  Image as ImageIcon,
  Italic,
  Link as LinkIcon,
  List,
  ListOrdered,
  Quote,
  Redo2,
  RemoveFormatting,
  Strikethrough,
  Underline,
  Undo2,
} from "lucide-react";
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode, type SyntheticEvent } from "react";
import { embeddedImage } from "../lib/images.js";
import { showFieldValues, TemplateFieldNode } from "../lib/template-field.js";

/** Tylko obrazy zapisane w treści: adres z internetu powiedziałby obcemu serwerowi, że ktoś otworzył wiadomość. */
const EmbeddedImage = Image.extend({
  parseHTML: () => [{ tag: 'img[src^="data:image/"]' }],
  addInputRules: () => [],
});

export interface RichEditorOptions {
  /** Treść na start; późniejsze zmiany tej wartości edytor pomija. */
  content: string;
  label: string;
  placeholder?: string;
  autoFocus?: "start" | "end" | false;
  /** `false` nie wpuszcza do treści obrazów, także wklejonych razem z tekstem. */
  images?: boolean;
  /** Obraz ze schowka trafia do treści; bez tego edytor oddaje go dalej, np. do załączników. */
  onImages?: (images: File[]) => void;
  /** Znane wartości pól szablonu; pole bez wartości jest wyróżnione. Brak pokazuje same nazwy, np. przy pisaniu szablonu. */
  fieldValues?: FieldValues;
  onChange: (html: string) => void;
}

/** Edytor treści wiadomości i podpisu; pokazuje go `RichText`. */
export function useRichEditor({
  content,
  label,
  placeholder,
  autoFocus,
  images = true,
  onImages,
  fieldValues,
  onChange,
}: RichEditorOptions) {
  const editor = useEditor({
    immediatelyRender: true,
    injectCSS: false,
    content,
    autofocus: autoFocus ?? false,
    extensions: [
      StarterKit.configure({
        heading: { levels: [1, 2, 3] },
        link: { openOnClick: false, defaultProtocol: "https", HTMLAttributes: { target: null, rel: null } },
      }),
      TemplateFieldNode,
      ...(images ? [EmbeddedImage.configure({ inline: true, allowBase64: true })] : []),
      Placeholder.configure({ placeholder: placeholder ?? "" }),
    ],
    editorProps: {
      attributes: { role: "textbox", "aria-multiline": "true", "aria-label": label },
      // Ctrl/⌘ + Enter wysyła wiadomość, więc edytor nie dodaje nowego wiersza
      handleKeyDown: (_, event) => event.key === "Enter" && (event.metaKey || event.ctrlKey),
      handlePaste: (_, event) => {
        const data = event.clipboardData;
        // Word i Excel obok tekstu dają też jego obraz; wtedy wklejamy sam tekst
        if (!onImages || !data || data.types.includes("text/plain") || data.types.includes("text/html")) return false;
        const files = [...data.files];
        if (!files.length || files.some((file) => !file.type.startsWith("image/"))) return false;
        event.preventDefault();
        onImages(files);
        return true;
      },
    },
    onUpdate: ({ editor: updated }) => onChange(updated.getHTML()),
  });
  useEffect(() => {
    if (fieldValues) showFieldValues(editor, fieldValues);
  }, [editor, fieldValues]);
  return editor;
}

/** Wstawia obrazy w miejscu kursora; oddaje te, których nie dało się odczytać. */
export async function insertImages(editor: Editor, files: readonly File[]): Promise<File[]> {
  const failed: File[] = [];
  for (const file of files) {
    const image = await embeddedImage(file);
    if (!image) failed.push(file);
    else if (!editor.isDestroyed) editor.chain().focus().setImage(image).run();
  }
  return failed;
}

/** Wstawianie do treści z menu: po zamknięciu menu fokus wraca do treści, a nie do przycisku. */
export function useMenuInsert(editor: Editor) {
  const inserted = useRef(false);
  return {
    insert: (html: string) => {
      inserted.current = editor.commands.insertContent(html);
    },
    onCloseAutoFocus: (event: Event) => {
      if (!inserted.current) return;
      inserted.current = false;
      event.preventDefault();
      editor.commands.focus();
    },
  };
}

interface Tool {
  id: string;
  label: string;
  icon: ReactNode;
  shortcut?: string;
  /** Czy formatowanie jest włączone w miejscu kursora; brak dla jednorazowych działań. */
  active?: (editor: Editor) => boolean;
  enabled?: (editor: Editor) => boolean;
  run: (editor: Editor) => void;
}

const chain = (editor: Editor) => editor.chain().focus();

const TOOLS: Tool[][] = [
  [
    {
      id: "bold",
      label: "Pogrubienie",
      icon: <Bold />,
      shortcut: "mod+b",
      active: (editor) => editor.isActive("bold"),
      run: (editor) => chain(editor).toggleBold().run(),
    },
    {
      id: "italic",
      label: "Kursywa",
      icon: <Italic />,
      shortcut: "mod+i",
      active: (editor) => editor.isActive("italic"),
      run: (editor) => chain(editor).toggleItalic().run(),
    },
    {
      id: "underline",
      label: "Podkreślenie",
      icon: <Underline />,
      shortcut: "mod+u",
      active: (editor) => editor.isActive("underline"),
      run: (editor) => chain(editor).toggleUnderline().run(),
    },
    {
      id: "strike",
      label: "Przekreślenie",
      icon: <Strikethrough />,
      shortcut: "mod+shift+s",
      active: (editor) => editor.isActive("strike"),
      run: (editor) => chain(editor).toggleStrike().run(),
    },
  ],
  [
    {
      id: "heading1",
      label: "Duży nagłówek",
      icon: <Heading1 />,
      active: (editor) => editor.isActive("heading", { level: 1 }),
      run: (editor) => chain(editor).toggleHeading({ level: 1 }).run(),
    },
    {
      id: "heading2",
      label: "Mały nagłówek",
      icon: <Heading2 />,
      active: (editor) => editor.isActive("heading", { level: 2 }),
      run: (editor) => chain(editor).toggleHeading({ level: 2 }).run(),
    },
  ],
  [
    {
      id: "bulletList",
      label: "Lista punktowana",
      icon: <List />,
      shortcut: "mod+shift+8",
      active: (editor) => editor.isActive("bulletList"),
      run: (editor) => chain(editor).toggleBulletList().run(),
    },
    {
      id: "orderedList",
      label: "Lista numerowana",
      icon: <ListOrdered />,
      shortcut: "mod+shift+7",
      active: (editor) => editor.isActive("orderedList"),
      run: (editor) => chain(editor).toggleOrderedList().run(),
    },
    {
      id: "blockquote",
      label: "Cytat",
      icon: <Quote />,
      shortcut: "mod+shift+b",
      active: (editor) => editor.isActive("blockquote"),
      run: (editor) => chain(editor).toggleBlockquote().run(),
    },
    {
      id: "codeBlock",
      label: "Kod",
      icon: <Code />,
      active: (editor) => editor.isActive("codeBlock"),
      run: (editor) => chain(editor).toggleCodeBlock().run(),
    },
  ],
];

const HISTORY: Tool[] = [
  {
    id: "clear",
    label: "Wyczyść formatowanie",
    icon: <RemoveFormatting />,
    run: (editor) => chain(editor).unsetAllMarks().clearNodes().run(),
  },
  {
    id: "undo",
    label: "Cofnij zmianę",
    icon: <Undo2 />,
    shortcut: "mod+z",
    enabled: (editor) => editor.can().undo(),
    run: (editor) => chain(editor).undo().run(),
  },
  {
    id: "redo",
    label: "Przywróć zmianę",
    icon: <Redo2 />,
    shortcut: "mod+shift+z",
    enabled: (editor) => editor.can().redo(),
    run: (editor) => chain(editor).redo().run(),
  },
];

const ALL_TOOLS = [...TOOLS.flat(), ...HISTORY];

function ToolButton({
  label,
  icon,
  shortcut,
  pressed,
  disabled,
  onClick,
}: {
  label: string;
  icon: ReactNode;
  shortcut?: string;
  pressed?: boolean;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <Tooltip content={label} shortcut={shortcut ? formatShortcut(shortcut) : undefined} side="top">
      <Button
        variant="ghost"
        size="sm"
        iconOnly
        aria-label={label}
        aria-pressed={pressed}
        // Wyłączony przycisk zgubiłby fokus, a po „Cofnij zmianę” można chcieć nacisnąć go jeszcze raz
        aria-disabled={disabled}
        tabIndex={-1}
        className={cn(pressed && "bg-bg-hover text-accent", disabled && "opacity-40")}
        // Kursor zostaje w treści, więc tekst pisany po kliknięciu trafia tam, gdzie trzeba
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => (disabled ? undefined : onClick())}
      >
        {icon}
      </Button>
    </Tooltip>
  );
}

/** Pasek jest jednym przystankiem klawisza Tab, a między przyciskami chodzi się strzałkami. */
function moveFocus(event: KeyboardEvent<HTMLDivElement>): void {
  const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
  const buttons = [...event.currentTarget.querySelectorAll<HTMLButtonElement>("button")];
  const current = buttons.indexOf(event.target as HTMLButtonElement);
  if (event.key === "Home") buttons[0]?.focus();
  else if (event.key === "End") buttons.at(-1)?.focus();
  else if (step) (current < 0 ? buttons[0] : buttons.at((current + step) % buttons.length))?.focus();
  else return;
  event.preventDefault();
}

/** „Wstaw pole” przy pisaniu szablonu i podpisu firmowego. */
function FieldMenu({ editor, fields }: { editor: Editor; fields: readonly TemplateField[] }) {
  const { insert, onCloseAutoFocus } = useMenuInsert(editor);
  return (
    <Menu>
      <MenuTrigger asChild>
        <Button variant="ghost" size="sm" icon={<Braces />} tabIndex={-1}>
          Wstaw pole
        </Button>
      </MenuTrigger>
      <MenuContent
        align="end"
        // Edytor szablonu stoi w oknie, a menu ma być nad nim
        className="z-[var(--mr-z-popover)]"
        onCloseAutoFocus={onCloseAutoFocus}
        onKeyDown={(event) => event.stopPropagation()}
      >
        {fields.map((field) => (
          <MenuItem key={field} onSelect={() => insert(fieldHtml(field))}>
            {fieldTitle(field)}
          </MenuItem>
        ))}
      </MenuContent>
    </Menu>
  );
}

function EditorToolbar({
  editor,
  fields,
  onPickImages,
}: {
  editor: Editor;
  fields?: readonly TemplateField[];
  onPickImages?: (files: File[]) => void;
}) {
  const picker = useRef<HTMLInputElement>(null);
  const [linking, setLinking] = useState(false);
  const state = useEditorState({
    editor,
    selector: ({ editor: current }) => ({
      ...Object.fromEntries(
        ALL_TOOLS.flatMap(({ id, active, enabled }) => [
          [id, active?.(current)],
          [`${id}:off`, enabled ? !enabled(current) : false],
        ]),
      ),
      link: current.isActive("link"),
      href: (current.getAttributes("link").href as string | undefined) ?? "",
    }),
  }) as Record<string, boolean | undefined> & { link: boolean; href: string };

  const button = ({ id, label, icon, shortcut, run }: Tool) => (
    <ToolButton
      key={id}
      label={label}
      icon={icon}
      shortcut={shortcut}
      pressed={state[id]}
      disabled={state[`${id}:off`]}
      onClick={() => run(editor)}
    />
  );

  // W drzewie Reacta okno jest wewnątrz formularza wiadomości, więc bez tego „Wstaw” wysłałoby wiadomość
  const stop = (event: SyntheticEvent) => event.stopPropagation();
  const dialog = (
    <div className="contents" onSubmit={stop} onKeyDown={stop} onPaste={stop}>
      <InputDialog
        open={linking}
        onOpenChange={setLinking}
        title={state.link ? "Zmień link" : "Wstaw link"}
        label="Adres strony albo e-mail"
        placeholder="acme.com/oferta"
        defaultValue={state.href}
        // Pusty adres usuwa link, więc przy nowym jest błędem
        validate={(value) => {
          if (!value.trim()) return state.link ? null : "Wpisz adres";
          return linkAddress(value) ? null : "To nie wygląda na adres strony ani e-mail";
        }}
        confirmLabel={state.link ? "Zapisz" : "Wstaw"}
        onConfirm={(value) => {
          const href = linkAddress(value);
          const target = chain(editor).extendMarkRange("link");
          if (!href) target.unsetLink().run();
          else if (editor.state.selection.empty && !state.link) {
            chain(editor)
              .insertContent([
                { type: "text", text: value.trim(), marks: [{ type: "link", attrs: { href } }] },
                { type: "text", text: " " },
              ])
              .run();
          } else target.setLink({ href }).run();
        }}
      />
    </div>
  );

  return (
    <div
      role="toolbar"
      aria-label="Formatowanie"
      tabIndex={0}
      className="flex flex-wrap items-center gap-x-1 gap-y-0.5 rounded-b-control border-t border-border-secondary px-1.5 py-1 outline-none focus-visible:outline-2 focus-visible:outline-accent"
      onKeyDown={moveFocus}
    >
      {TOOLS.map((group) => (
        <div key={group[0]!.id} className="flex items-center gap-0.5 border-r border-border-secondary pr-1">
          {group.map(button)}
        </div>
      ))}
      <div className="flex items-center gap-0.5 border-r border-border-secondary pr-1">
        <ToolButton label="Link" icon={<LinkIcon />} pressed={state.link} onClick={() => setLinking(true)} />
        {onPickImages ? (
          <>
            <ToolButton label="Wstaw obraz" icon={<ImageIcon />} onClick={() => picker.current?.click()} />
            <input
              ref={picker}
              type="file"
              accept="image/*"
              multiple
              hidden
              onChange={(event) => {
                onPickImages([...(event.target.files ?? [])]);
                event.target.value = "";
              }}
            />
          </>
        ) : null}
      </div>
      <div className="flex items-center gap-0.5">{HISTORY.map(button)}</div>
      {fields ? <FieldMenu editor={editor} fields={fields} /> : null}
      {dialog}
    </div>
  );
}

/** Pole z formatowaniem: treść i pasek narzędzi pod nią. */
export function RichText({
  editor,
  fields,
  onPickImages,
  className,
  fill,
}: {
  editor: Editor;
  /** Pola do wstawienia w szablon albo podpis firmowy; brak ukrywa „Wstaw pole”. */
  fields?: readonly TemplateField[];
  /** Brak ukrywa przycisk „Wstaw obraz”. */
  onPickImages?: (files: File[]) => void;
  /** Wysokość pola; `fill` zajmuje całe wolne miejsce. */
  className?: string;
  fill?: boolean;
}) {
  return (
    <div
      className={cn(
        "flex flex-col rounded-control border border-border-primary bg-bg-tertiary text-sm transition-colors focus-within:border-accent",
        fill && "min-h-52 flex-1",
      )}
    >
      <EditorContent
        editor={editor}
        // Całe pole przyjmuje kliknięcie, nie tylko wiersze z tekstem
        className={cn(
          "aven-editor flex flex-col overflow-y-auto [&>.ProseMirror]:flex-1",
          fill && "min-h-0 flex-1",
          className,
        )}
      />
      <EditorToolbar editor={editor} fields={fields} onPickImages={onPickImages} />
    </div>
  );
}
