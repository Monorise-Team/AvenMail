"use client";

import { UNDO_SECONDS } from "@aven/client/display";
import {
  Button,
  formatShortcut,
  SettingRow,
  SettingSection,
  SettingToggleRow,
  Select,
  useToast,
} from "@monorise-team/ui";
import { useState } from "react";
import { useMailClient } from "../lib/context.js";
import { canOpenMailLinks, registerMailLinks } from "../lib/mail-links.js";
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
import { useShortcuts } from "../lib/shortcuts.js";
import { TrustedSenders } from "./TrustedSenders.js";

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

/** „Ustawienia”, „Poczta”: czytanie, cofanie wysyłki i powiadomienia. */
export function MailPreferences({ canRead }: { canRead: boolean }) {
  const { platform } = useMailClient();
  const { toast } = useToast();
  const { readingPane, markRead, defaultReply, groupThreads, undoSeconds, notifications } = usePreferences();
  const { keys } = useShortcuts();
  // Przeglądarka pyta o zgodę dopiero po kliknięciu i sama nie mówi o jej zmianie
  const [permission, setPermission] = useState(() => notificationPermission(platform));
  const replyDescription = [
    keys.reply
      ? `Wybiera działanie pierwszego przycisku odpowiedzi i klawisza ${formatShortcut(keys.reply)}.`
      : "Wybiera działanie pierwszego przycisku odpowiedzi.",
    keys.replyAll ? `Klawisz ${formatShortcut(keys.replyAll)} zawsze odpowiada wszystkim.` : null,
  ]
    .filter(Boolean)
    .join(" ");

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
          description={replyDescription}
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
        {canRead ? <TrustedSenders /> : null}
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
        {canOpenMailLinks(platform) ? (
          <SettingRow
            label="Adresy e-mail na stronach"
            description="Kliknięty adres otworzy nową wiadomość w AvenMail. Zgodę cofniesz w ustawieniach przeglądarki."
            control={
              <Button
                variant="outline"
                onClick={() => {
                  registerMailLinks();
                  toast({
                    title: "Potwierdź zgodę przy pasku adresu",
                    description: "Jeśli przeglądarka o nic nie pyta, adresy już otwierają się w AvenMail.",
                  });
                }}
              >
                Otwieraj w AvenMail
              </Button>
            }
          />
        ) : null}
      </SettingSection>
    </>
  );
}
