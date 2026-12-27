import { FIELD_LABELS, fieldToken, isTemplateField, type FieldValues } from "@aven/client/display";
import type { TemplateField } from "@aven/contracts";
import { Node, type Editor } from "@tiptap/core";

interface FieldStorage {
  /** `null` przy pisaniu szablonu, gdzie pole ma tylko nazwę. */
  values: FieldValues | null;
  /** Odświeża każde pole widoczne w edytorze. */
  views: Set<() => void>;
}

declare module "@tiptap/core" {
  interface Storage {
    templateField: FieldStorage;
  }
}

function describe(field: TemplateField, values: FieldValues | null) {
  const value = values?.[field]?.trim();
  if (value) return { state: "filled", text: value, title: `AvenMail wpisze tu: ${FIELD_LABELS[field]}` };
  if (values) return { state: "empty", text: fieldToken(field), title: "Uzupełnij to pole" };
  return { state: "name", text: fieldToken(field), title: `AvenMail wpisze tu: ${FIELD_LABELS[field]}` };
}

/**
 * Pole szablonu w treści, np. „[imię i nazwisko odbiorcy]”. Edytor traktuje je jak jeden znak, a w HTML ma ten sam zapis
 * co `fieldHtml`. Znana wartość jest tylko pokazana: do treści wchodzi dopiero przy wysyłaniu, bo odbiorca może się
 * jeszcze zmienić.
 */
export const TemplateFieldNode = Node.create<object, FieldStorage>({
  name: "templateField",
  group: "inline",
  inline: true,
  atom: true,
  addStorage: () => ({ values: null, views: new Set() }),
  addAttributes: () => ({
    field: {
      default: null,
      parseHTML: (element) => element.getAttribute("data-field"),
      renderHTML: ({ field }) => ({ "data-field": field as string }),
    },
  }),
  parseHTML: () => [
    {
      tag: "span[data-field]",
      getAttrs: (element) => (isTemplateField(element.getAttribute("data-field") ?? "") ? null : false),
    },
  ],
  renderHTML: ({ node, HTMLAttributes }) => ["span", HTMLAttributes, fieldToken(node.attrs.field as TemplateField)],
  renderText: ({ node }) => fieldToken(node.attrs.field as TemplateField),
  addNodeView() {
    const { storage } = this;
    return ({ node }) => {
      const dom = document.createElement("span");
      dom.className = "aven-field";
      const show = () => {
        const { state, text, title } = describe(node.attrs.field as TemplateField, storage.values);
        dom.dataset.state = state;
        dom.textContent = text;
        dom.title = title;
      };
      show();
      storage.views.add(show);
      return { dom, ignoreMutation: () => true, destroy: () => void storage.views.delete(show) };
    };
  },
});

/** Pokazuje wartości pól bez zmiany treści: szkic nie staje się przez to zaczęty, a „Cofnij” o tym nie wie. */
export function showFieldValues(editor: Editor, values: FieldValues): void {
  const { templateField } = editor.storage;
  templateField.values = values;
  for (const show of templateField.views) show();
}
