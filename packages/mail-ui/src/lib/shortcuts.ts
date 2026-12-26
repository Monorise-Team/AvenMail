import type { ShortcutHelpCategory } from "@monorise-team/ui";
import type { Platform } from "./context.js";

/** Ściąga pod klawiszem `?`. Skróty wykonuje `MailApp` i `Composer`, więc nowy dopisz w obu miejscach. */
export function shortcutsFor(platform: Platform): readonly ShortcutHelpCategory[] {
  return [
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
        ...(platform === "web" ? [{ label: "Drukuj wiadomość", shortcut: "mod+p" }] : []),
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
      items: [
        { label: "Wyślij", shortcut: "mod+enter" },
        { label: "Wyślij i archiwizuj", shortcut: "mod+shift+enter" },
      ],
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
}
