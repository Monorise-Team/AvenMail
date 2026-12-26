/** Edytor treści w testach: jsdom nie umie pisać w `contenteditable`, więc tekst wstawia sam TipTap. */
import { act, screen, within } from "@testing-library/react";
import type { Editor } from "@tiptap/react";

/** Edytor z pola „Treść”; TipTap zapisuje go na elemencie strony. */
export const editorOf = (element: HTMLElement): Editor => (element as unknown as { editor: Editor }).editor;

/** Zastępuje całą treść, tak jak osoba, która zaznaczyła wszystko i zaczęła pisać. */
export function writeContent(element: HTMLElement, html: string): void {
  act(() => void editorOf(element).commands.setContent(html, { emitUpdate: true }));
}

/** Dane schowka z plikami i tekstem. */
export const clipboard = (files: File[], texts: Record<string, string> = {}) => ({
  types: [...Object.keys(texts), ...(files.length ? ["Files"] : [])],
  files,
  items: files.map((file) => ({ kind: "file", type: file.type, getAsFile: () => file })),
  getData: (type: string) => texts[type] ?? "",
});

/** Rozwinięte okno pisania albo odpowiedź pod otwartą wiadomością (bez zwiniętych pasków). */
export function openedComposer(): HTMLElement {
  const opened = [...document.querySelectorAll<HTMLElement>("[data-composer]")].filter((composer) =>
    composer.querySelector("form:not([hidden])"),
  );
  if (opened.length !== 1) throw new Error(`Otwartych okien pisania: ${opened.length}, a miało być jedno`);
  return opened[0]!;
}

/** Przycisk z paska nad wiadomością; te same działania stoją też pod nią. */
export const toolbarButton = (name: string): HTMLElement =>
  within(screen.getByRole("toolbar", { name: "Działania na wiadomości" })).getByRole("button", { name });
