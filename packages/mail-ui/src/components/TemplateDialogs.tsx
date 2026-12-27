"use client";

import { editorText, errorMessage, SIGNATURE_FIELDS } from "@aven/client/display";
import {
  MAX_SIGNATURE_LENGTH,
  MAX_TEMPLATE_LENGTH,
  MAX_TEMPLATE_NAME,
  TEMPLATE_FIELDS,
  type MailTemplate,
  type TemplateScope,
} from "@aven/contracts";
import { Button, Dialog, TextField, useToast } from "@monorise-team/ui";
import { useState, type ReactNode } from "react";
import { cleanTemplate } from "../lib/html.js";
import { useSaveCompanySignature, useSaveTemplate } from "../lib/templates.js";
import { ContentField } from "./ContentField.js";
import { useRichEditor } from "./RichText.js";

/** Okno z formularzem; błąd stoi nad przyciskami. */
function FormDialog({
  title,
  saving,
  problem,
  onSubmit,
  onClose,
  children,
}: {
  title: string;
  saving: boolean;
  problem: string | null;
  onSubmit: () => void;
  onClose: () => void;
  children: ReactNode;
}) {
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={title}
      className="max-w-2xl"
    >
      <form
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          if (!saving) onSubmit();
        }}
      >
        {children}
        {problem ? (
          <p role="alert" className="text-sm text-danger">
            {problem}
          </p>
        ) : null}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose}>
            Anuluj
          </Button>
          <Button type="submit" variant="primary" disabled={saving}>
            {saving ? "Zapisywanie…" : "Zapisz"}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

/** Nowy szablon albo zmiana istniejącego (`template`). */
export function TemplateDialog({
  scope,
  template,
  onClose,
}: {
  scope: TemplateScope;
  template?: MailTemplate;
  onClose: () => void;
}) {
  const { toast } = useToast();
  const [name, setName] = useState(template?.name ?? "");
  const [subject, setSubject] = useState(template?.subject ?? "");
  const [content, setContent] = useState(() => cleanTemplate(template?.content ?? ""));
  const [invalid, setInvalid] = useState<string | null>(null);
  const save = useSaveTemplate({ scope, id: template?.id });
  const editor = useRichEditor({
    content,
    label: "Treść",
    placeholder: "Np. Dzień dobry, przypominam o fakturze",
    images: false,
    onChange: setContent,
  });

  function submit() {
    const problem = !name.trim()
      ? "Wpisz nazwę szablonu"
      : !editorText(content).trim()
        ? "Wpisz treść szablonu"
        : content.length > MAX_TEMPLATE_LENGTH
          ? "Treść szablonu jest za długa"
          : null;
    setInvalid(problem);
    if (problem) return;
    save.mutate(
      { name: name.trim(), subject: subject.trim(), content },
      {
        onSuccess: () => {
          toast({ tone: "success", title: "Szablon zapisany" });
          onClose();
        },
      },
    );
  }

  return (
    <FormDialog
      title={template ? "Zmień szablon" : scope === "company" ? "Nowy szablon firmowy" : "Nowy szablon"}
      saving={save.isPending}
      problem={invalid ?? (save.error ? errorMessage(save.error) : null)}
      onSubmit={submit}
      onClose={onClose}
    >
      <TextField
        label="Nazwa"
        placeholder="Np. Przypomnienie o fakturze"
        maxLength={MAX_TEMPLATE_NAME}
        autoFocus={!template}
        value={name}
        onChange={({ target }) => setName(target.value)}
      />
      <TextField
        label="Temat"
        hint="Wpisze się sam, gdy wiadomość nie ma jeszcze tematu."
        maxLength={998}
        value={subject}
        onChange={({ target }) => setSubject(target.value)}
      />
      <ContentField
        editor={editor}
        label="Treść"
        hint="Pola w nawiasach AvenMail wypełnia sam, a o brakujące zapyta przed wysłaniem."
        fields={TEMPLATE_FIELDS}
      />
    </FormDialog>
  );
}

/** Wspólny wzór podpisu całej firmy. */
export function CompanySignatureDialog({ signature, onClose }: { signature: string | null; onClose: () => void }) {
  const { toast } = useToast();
  const [content, setContent] = useState(() => cleanTemplate(signature ?? ""));
  const [invalid, setInvalid] = useState<string | null>(null);
  const save = useSaveCompanySignature();
  const editor = useRichEditor({
    content,
    label: "Podpis",
    placeholder: "Np. imię i nazwisko, stanowisko, nazwa firmy, telefon",
    images: false,
    onChange: setContent,
  });

  function submit() {
    const problem = !editorText(content).trim()
      ? "Wpisz treść podpisu"
      : content.length > MAX_SIGNATURE_LENGTH
        ? "Podpis jest za długi. Skróć go."
        : null;
    setInvalid(problem);
    if (problem) return;
    save.mutate(content, {
      onSuccess: () => {
        toast({ tone: "success", title: "Podpis firmowy zapisany" });
        onClose();
      },
    });
  }

  return (
    <FormDialog
      title="Podpis firmowy"
      saving={save.isPending}
      problem={invalid ?? (save.error ? errorMessage(save.error) : null)}
      onSubmit={submit}
      onClose={onClose}
    >
      <ContentField
        editor={editor}
        label="Podpis"
        hint="Podpisy już wstawione do skrzynek zostają bez zmian."
        fields={SIGNATURE_FIELDS}
      />
    </FormDialog>
  );
}
