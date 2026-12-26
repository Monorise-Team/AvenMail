"use client";

import { Button, SettingRow, SettingSection, SettingToggleRow, Select } from "@monorise-team/ui";
import { Keyboard } from "lucide-react";
import { useState } from "react";
import { useMailClient } from "../lib/context.js";
import { notificationPermission } from "../lib/new-mail.js";
import { changePreferences, UNDO_SECONDS, usePreferences } from "../lib/preferences.js";

/** „Ustawienia”, „Poczta”: cofanie wysyłki, powiadomienia i ściąga ze skrótami. */
export function MailPreferences({ onShowShortcuts }: { onShowShortcuts: () => void }) {
  const { platform } = useMailClient();
  const { undoSeconds, notifications } = usePreferences();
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
  );
}
