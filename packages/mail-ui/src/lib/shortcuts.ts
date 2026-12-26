import type { ShortcutHelpCategory } from "@monorise-team/ui";

/** Ściąga pod klawiszem `?`. Skróty wykonuje `MailApp`, więc nowy dopisz w obu miejscach. */
export const SHORTCUTS: readonly ShortcutHelpCategory[] = [
  {
    category: "Poczta",
    items: [
      { label: "Paleta poleceń", shortcut: "mod+k" },
      { label: "Nowa wiadomość", shortcut: "c" },
      { label: "Szukaj w folderze", shortcut: "/" },
      { label: "Następna wiadomość", shortcut: "j" },
      { label: "Poprzednia wiadomość", shortcut: "k" },
      { label: "Odznacz albo zamknij wiadomość", shortcut: "escape" },
    ],
  },
  {
    category: "Zaznaczone albo otwarta wiadomość",
    items: [
      { label: "Archiwizuj", shortcut: "e" },
      { label: "Przenieś do folderu", shortcut: "v" },
      { label: "Usuń", shortcut: "#" },
      { label: "Oznacz jako spam", shortcut: "!" },
      { label: "Gwiazdka", shortcut: "s" },
      { label: "Przeczytana albo nieprzeczytana", shortcut: "u" },
      { label: "Odpowiedz", shortcut: "r" },
      { label: "Odpowiedz wszystkim", shortcut: "a" },
      { label: "Przekaż dalej", shortcut: "f" },
    ],
  },
  {
    category: "Zaznaczanie",
    items: [
      { label: "Zaznacz wiadomość", shortcut: "x" },
      { label: "Zaznacz całą listę", shortcut: "mod+a" },
    ],
  },
  {
    category: "Pisanie",
    items: [{ label: "Wyślij", shortcut: "mod+enter" }],
  },
  {
    category: "Aplikacja",
    items: [
      { label: "Ustawienia", shortcut: "g o" },
      { label: "Wygląd", shortcut: "g w" },
      { label: "Skróty klawiszowe", shortcut: "?" },
    ],
  },
];
