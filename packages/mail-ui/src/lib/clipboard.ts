export const COPY_FAILED = {
  tone: "danger",
  title: "Nie udało się skopiować",
  description: "Przeglądarka nie pozwala tej stronie zapisać w schowku.",
} as const;

/** Kopiuje tekst do schowka; `false`, gdy przeglądarka go blokuje (wtedy pokaż `COPY_FAILED`). */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}
