import type { Node } from "@tiptap/pm/model";
import { createNodeFromContent, type Editor } from "@tiptap/react";
import { cleanSignature } from "./html.js";

/** Podpis jako elementy edytora, takie same jak po wstawieniu go razem z treścią na start. */
const signatureNodes = (editor: Editor, signature: string | null): readonly Node[] =>
  signature ? (createNodeFromContent(cleanSignature(signature), editor.schema, { slice: false }) as Node).children : [];

/**
 * Podmienia podpis po zmianie skrzynki. Podpis, który osoba zmieniła albo usunęła, zostaje bez zmian. Podmiana nie
 * trafia do „Cofnij” w edytorze, bo cofnęłaby podpis, ale nie skrzynkę.
 */
export function swapSignature(editor: Editor, previous: string | null, next: string | null): void {
  const { doc, tr, schema } = editor.state;
  const before = signatureNodes(editor, previous);
  const after = signatureNodes(editor, next);
  tr.setMeta("addToHistory", false);
  const separator = schema.nodes.paragraph!.create();

  if (!before.length) {
    if (!after.length) return;
    const separated = doc.childCount > 1 && doc.lastChild?.eq(separator);
    editor.view.dispatch(tr.insert(doc.content.size, separated ? after : [separator, ...after]));
    return;
  }

  const blocks = doc.children;
  let index = blocks.length - before.length;
  while (index >= 0 && !before.every((node, offset) => node.eq(blocks[index + offset]!))) index -= 1;
  if (index < 0) return;
  const size = (nodes: readonly Node[]) => nodes.reduce((sum, node) => sum + node.nodeSize, 0);
  const from = size(blocks.slice(0, index));
  // Treść nie może zostać całkiem pusta
  const replacement = after.length || before.length < blocks.length ? after : [separator];
  editor.view.dispatch(tr.replaceWith(from, from + size(before), replacement));
}
