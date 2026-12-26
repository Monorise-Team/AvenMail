/** Ile sekund wiadomość czeka po „Wyślij” na „Cofnij”; 0 wysyła od razu. */
export const UNDO_SECONDS = [0, 5, 10, 20, 30] as const;
export type UndoSeconds = (typeof UNDO_SECONDS)[number];
export const DEFAULT_UNDO_SECONDS: UndoSeconds = 5;
