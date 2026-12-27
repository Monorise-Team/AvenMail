"use client";

import { fieldTitle, type FieldValues } from "@aven/client/display";
import type { MailTemplate, TemplateField } from "@aven/contracts";
import {
  Button,
  Dialog,
  Menu,
  MenuContent,
  MenuGroup,
  MenuItem,
  MenuLabel,
  MenuSeparator,
  MenuTrigger,
  TextField,
} from "@monorise-team/ui";
import { LayoutTemplate, Settings2 } from "lucide-react";
import { useState, type SyntheticEvent } from "react";
import { parseMessageWindow } from "../lib/message-window.js";
import { useTemplates } from "../lib/templates.js";
import { openHash, TEMPLATES_SECTION, useHash } from "../lib/views.js";

const GROUPS = [
  { scope: "personal", label: "Moje" },
  { scope: "company", label: "Firmowe" },
] as const;

/** „Szablon” w oknie pisania: osobiste i firmowe do wstawienia oraz przejście do „Ustawień”. */
export function TemplateMenu({
  disabled,
  onChoose,
  onCloseAutoFocus,
}: {
  disabled: boolean;
  onChoose: (template: MailTemplate) => void;
  onCloseAutoFocus: (event: Event) => void;
}) {
  const templates = useTemplates();
  // Osobne okno wiadomości pokazuje tylko ją, a przejście do „Ustawień” zamknęłoby zaczętą odpowiedź
  const canManage = parseMessageWindow(useHash()) === null;
  // Pisać można i bez szablonów, więc nieudane pobranie nie zajmuje osoby błędem
  if (templates.isError && !templates.data) return null;
  const groups = GROUPS.map(({ scope, label }) => ({
    label,
    items: templates.data?.filter((template) => template.scope === scope) ?? [],
  })).filter(({ items }) => items.length);
  return (
    <Menu>
      <MenuTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="md"
          icon={<LayoutTemplate />}
          disabled={disabled || templates.isPending}
        >
          Szablon
        </Button>
      </MenuTrigger>
      <MenuContent
        align="start"
        className="max-h-[min(24rem,var(--radix-dropdown-menu-content-available-height))] max-w-80 overflow-y-auto"
        onCloseAutoFocus={onCloseAutoFocus}
      >
        {groups.map(({ label, items }) => (
          <MenuGroup key={label}>
            <MenuLabel>{label}</MenuLabel>
            {items.map((template) => (
              <MenuItem key={template.id} onSelect={() => onChoose(template)}>
                {template.name}
              </MenuItem>
            ))}
          </MenuGroup>
        ))}
        {groups.length ? null : <MenuItem disabled>Nie masz jeszcze szablonów</MenuItem>}
        {canManage ? (
          <>
            <MenuSeparator />
            <MenuItem icon={<Settings2 />} onSelect={() => openHash(TEMPLATES_SECTION.href)}>
              Zarządzaj szablonami
            </MenuItem>
          </>
        ) : null}
      </MenuContent>
    </Menu>
  );
}

/** Pytanie o dane, których AvenMail nie zna, zanim wiadomość wyjdzie z pustym polem. */
export function MissingFieldsDialog({
  fields,
  onCancel,
  onConfirm,
}: {
  fields: readonly TemplateField[];
  onCancel: () => void;
  onConfirm: (values: FieldValues) => void;
}) {
  const [values, setValues] = useState<FieldValues>({});
  const complete = fields.every((field) => values[field]?.trim());
  // W drzewie Reacta okno jest wewnątrz formularza wiadomości, więc bez tego jego klawisze i pliki trafiłyby też tam
  const stop = (event: SyntheticEvent) => event.stopPropagation();
  return (
    <div className="contents" onSubmit={stop} onKeyDown={stop} onPaste={stop}>
      <Dialog
        open
        onOpenChange={(open) => {
          if (!open) onCancel();
        }}
        title="Uzupełnij pola"
        description="Tych danych AvenMail nie zna. Wpisz je, a trafią do treści."
      >
        <form
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (complete) onConfirm(values);
          }}
        >
          {fields.map((field, index) => (
            <TextField
              key={field}
              label={fieldTitle(field)}
              autoFocus={index === 0}
              autoComplete="off"
              maxLength={200}
              value={values[field] ?? ""}
              onChange={({ target }) => setValues((current) => ({ ...current, [field]: target.value }))}
            />
          ))}
          <div className="flex flex-wrap justify-end gap-2">
            <Button type="button" variant="secondary" onClick={onCancel}>
              Wróć do wiadomości
            </Button>
            <Button type="submit" variant="primary" disabled={!complete}>
              Wstaw i wyślij
            </Button>
          </div>
        </form>
      </Dialog>
    </div>
  );
}
