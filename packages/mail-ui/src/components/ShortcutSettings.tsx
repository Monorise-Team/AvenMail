"use client";

import { Button, SettingRow, SettingSection, SettingToggleRow, ShortcutRecorder, useToast } from "@monorise-team/ui";
import { Keyboard } from "lucide-react";
import {
  changeShortcut,
  replaceShortcuts,
  restoreAllShortcuts,
  restoreShortcut,
  setShortcutsEnabled,
  SHORTCUT_ACTIONS,
  SHORTCUT_CATEGORIES,
  shortcutProblem,
  useShortcuts,
} from "../lib/shortcuts.js";

/** „Ustawienia”, „Skróty”: wyłącznik, ściąga, przywracanie i własne klawisze dla działań poczty. */
export function ShortcutSettings({ onShowShortcuts }: { onShowShortcuts: () => void }) {
  const { enabled, configured, own } = useShortcuts();
  const { toast } = useToast();
  const hasChanges = Object.keys(own).length > 0;

  const handleRestoreAll = () => {
    const previous = restoreAllShortcuts();
    toast({
      title: "Przywrócono domyślne skróty",
      duration: 8000,
      progress: true,
      action: {
        label: "Cofnij",
        onClick: () => replaceShortcuts(previous),
      },
    });
  };

  return (
    <>
      <SettingSection title="Klawiatura">
        <SettingToggleRow
          label="Skróty jednym klawiszem"
          description="Po wyłączeniu klawisze niczego nie zmieniają w poczcie. Zostają paleta poleceń, Escape, ściąga i skróty w oknie pisania."
          checked={enabled}
          onCheckedChange={setShortcutsEnabled}
        />
        <SettingRow
          label="Ściąga"
          control={
            <Button variant="secondary" icon={<Keyboard aria-hidden />} onClick={onShowShortcuts}>
              Pokaż skróty
            </Button>
          }
        />
        <SettingRow
          label="Przywróć domyślne"
          description="Cofa wszystkie zmiany klawiszy."
          control={
            <Button variant="secondary" disabled={!hasChanges} onClick={handleRestoreAll}>
              Przywróć wszystkie
            </Button>
          }
        />
      </SettingSection>
      <p className="text-sm text-text-secondary">
        Kliknij klawisz i naciśnij nowy. Backspace wyłącza skrót, a Escape zostawia poprzedni.
      </p>
      {SHORTCUT_CATEGORIES.map((category) => {
        const isNavigation = category === "Przechodzenie";
        return (
          <SettingSection key={category} title={category}>
            {SHORTCUT_ACTIONS.filter((action) => action.category === category).map((action) => {
              const changed = configured[action.id] !== action.defaultShortcut;
              return (
                <SettingRow
                  key={action.id}
                  label={action.label}
                  // W wąskim oknie klawisz schodzi pod nazwę, zamiast łamać ją w środku słowa
                  className="[&>:first-child]:basis-32"
                  control={
                    <ShortcutRecorder
                      value={configured[action.id]}
                      label={action.label}
                      placeholder="Brak"
                      disabled={!enabled}
                      allowSequence={isNavigation}
                      sequence={isNavigation}
                      showSequenceToggle={false}
                      validate={(candidate) => shortcutProblem(action.id, candidate, configured)}
                      onChange={(next) => {
                        changeShortcut(action.id, next);
                      }}
                      onReset={
                        changed
                          ? () => {
                              const problem = restoreShortcut(action.id);
                              if (problem) toast({ tone: "warning", title: problem });
                            }
                          : undefined
                      }
                    />
                  }
                />
              );
            })}
          </SettingSection>
        );
      })}
    </>
  );
}
