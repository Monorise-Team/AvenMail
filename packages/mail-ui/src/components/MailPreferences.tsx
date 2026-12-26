"use client";

import { UNDO_SECONDS } from "@aven/client/display";
import { Button, SettingRow, SettingSection, SettingToggleRow, Select } from "@monorise-team/ui";
import { Keyboard } from "lucide-react";
import { useState } from "react";
import { useMailClient } from "../lib/context.js";
import { notificationPermission } from "../lib/new-mail.js";
import {
  changePreferences,
  DEFAULT_REPLIES,
  MARK_READ_MODES,
  READING_PANES,
  usePreferences,
  type DefaultReply,
  type MarkReadMode,
  type ReadingPane,
} from "../lib/preferences.js";

const READING_PANE_LABELS: Record<ReadingPane, string> = {
  right: "Z prawej strony listy",
  bottom: "Pod listą",
  hidden: "Wyłączone",
};

const MARK_READ_LABELS: Record<MarkReadMode, string> = {
  instant: "Od razu po otwarciu",
  delayed: "Po 2 sekundach",
  manual: "Ręcznie",
};

const DEFAULT_REPLY_LABELS: Record<DefaultReply, string> = {
  sender: "Do nadawcy",
  all: "Do wszystkich",
};

/** „Ustawienia”, „Poczta”: czytanie, cofanie wysyłki, powiadomienia i ściąga ze skrótami. */
export function MailPreferences({ onShowShortcuts }: { onShowShortcuts: () => void }) {
  const { platform } = useMailClient();
  const { readingPane, markRead, defaultReply, groupThreads, undoSeconds, notifications } = usePreferences();
  // Przeglądarka pyta o zgodę dopiero po kliknięciu i sama nie mówi o jej zmianie
  const [permission, setPermission] = useState(() => notificationPermission(platform));

  const changeNotifications = async (on: boolean) => {
    if (on && permission === "default") {
      const answer = await Notification.requestPermission();
      setPermission(answer);
      if (answer !== "granted") return;
    }
    changePreferences({ notifications: on });
  };

  return (
    <>
      <SettingSection title="Czytanie">
        <SettingRow
          label="Okienko czytania"
          description="Gdzie otwiera się wybrana wiadomość. Gdy jest wyłączone, wiadomość otwiera się w miejscu listy."
          control={
            <Select
              value={readingPane}
              onChange={({ target }) => {
                const next = READING_PANES.find((pane) => pane === target.value);
                if (next) changePreferences({ readingPane: next });
              }}
            >
              {READING_PANES.map((pane) => (
                <option key={pane} value={pane}>
                  {READING_PANE_LABELS[pane]}
                </option>
              ))}
            </Select>
          }
        />
        <SettingRow
          label="Oznaczanie jako przeczytane"
          description="Kiedy otwarta wiadomość zmienia stan na przeczytaną."
          control={
            <Select
              value={markRead}
              onChange={({ target }) => {
                const next = MARK_READ_MODES.find((mode) => mode === target.value);
                if (next) changePreferences({ markRead: next });
              }}
            >
              {MARK_READ_MODES.map((mode) => (
                <option key={mode} value={mode}>
                  {MARK_READ_LABELS[mode]}
                </option>
              ))}
            </Select>
          }
        />
        <SettingRow
          label="Domyślna odpowiedź"
          description="Wybiera działanie pierwszego przycisku odpowiedzi i klawisza R. Klawisz A zawsze odpowiada wszystkim."
          control={
            <Select
              value={defaultReply}
              onChange={({ target }) => {
                const next = DEFAULT_REPLIES.find((reply) => reply === target.value);
                if (next) changePreferences({ defaultReply: next });
              }}
            >
              {DEFAULT_REPLIES.map((reply) => (
                <option key={reply} value={reply}>
                  {DEFAULT_REPLY_LABELS[reply]}
                </option>
              ))}
            </Select>
          }
        />
        <SettingToggleRow
          label="Grupuj w rozmowy"
          description="Wiadomość i odpowiedzi na nią są na liście jednym wierszem, a po otwarciu widać całą rozmowę."
          checked={groupThreads}
          onCheckedChange={(on) => changePreferences({ groupThreads: on })}
        />
      </SettingSection>
      <SettingSection title="Pisanie i powiadomienia">
        <SettingRow
          label="Cofanie wysyłki"
          description="Tyle czasu wiadomość czeka po „Wyślij” na „Cofnij”."
          control={
            <Select
              value={undoSeconds}
              onChange={({ target }) =>
                changePreferences({ undoSeconds: UNDO_SECONDS.find((seconds) => seconds === Number(target.value)) })
              }
            >
              {UNDO_SECONDS.map((seconds) => (
                <option key={seconds} value={seconds}>
                  {seconds ? `${seconds} sekund` : "Wysyłaj od razu"}
                </option>
              ))}
            </Select>
          }
        />
        {permission ? (
          <SettingToggleRow
            label="Powiadomienia o nowej poczcie"
            description={
              permission === "denied"
                ? "Przeglądarka blokuje powiadomienia z AvenMail. Odblokuj je w ustawieniach strony obok paska adresu, a potem odśwież stronę."
                : "Pokazują nadawcę i temat, gdy AvenMail jest otwarty w tle. Dotyczą wszystkich Twoich skrzynek."
            }
            checked={notifications && permission === "granted"}
            disabled={permission === "denied"}
            onCheckedChange={(on) => void changeNotifications(on)}
          />
        ) : null}
        <SettingRow
          label="Skróty klawiszowe"
          description="Całą pocztę da się obsłużyć z klawiatury, a paleta poleceń otwiera się pod Ctrl albo ⌘ i K."
          control={
            <Button variant="secondary" icon={<Keyboard aria-hidden />} onClick={onShowShortcuts}>
              Pokaż skróty
            </Button>
          }
        />
      </SettingSection>
    </>
  );
}
