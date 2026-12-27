"use client";

import {
  editorText,
  errorMessage,
  fillHtml,
  MAILBOX_SAVED_TOAST,
  MAILBOX_SENDER_NAME_HINT,
  MAILBOX_SENDER_NAME_PLACEHOLDER,
  MAILBOX_SIGNATURE_HINT,
  MAILBOX_SIGNATURE_PLACEHOLDER,
  MAILBOX_SIGNATURE_TOO_LONG,
  missingFields,
  missingFieldsProblem,
  ownFields,
} from "@aven/client/display";
import { MAX_SIGNATURE_LENGTH, type MailAccount, type Me } from "@aven/contracts";
import { Button, Dialog, TextField, useToast } from "@monorise-team/ui";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { useMailClient } from "../lib/context.js";
import { cleanSignature, cleanTemplate } from "../lib/html.js";
import { useCompanySignature } from "../lib/templates.js";
import { ContentField } from "./ContentField.js";
import { useRichEditor } from "./RichText.js";

/** Podpis nie ma odbiorcy, więc pole, którego nie wypełniły dane osoby, zostaje wyróżnione. */
const NO_VALUES = {};

/** Nazwa nadawcy i podpis skrzynki. Hasła i serwerów tu nie ma, bo zmiana nie łączy się z serwerem poczty. */
export function MailboxDialog({
  person,
  account,
  suggestion,
  onClose,
}: {
  person: Pick<Me, "employee" | "organization">;
  account: MailAccount;
  /** Podpis firmowy podpowiedziany nowej skrzynce. */
  suggestion?: string;
  onClose: () => void;
}) {
  const { client } = useMailClient();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [displayName, setDisplayName] = useState(account.displayName ?? "");
  const forPerson = (companySignature: string) => cleanTemplate(fillHtml(companySignature, ownFields(person)));
  const [signature, setSignature] = useState(() =>
    suggestion ? forPerson(suggestion) : cleanSignature(account.signature ?? ""),
  );
  const { data: companySignature } = useCompanySignature();
  const editor = useRichEditor({
    content: signature,
    label: "Podpis",
    placeholder: MAILBOX_SIGNATURE_PLACEHOLDER,
    images: false,
    fieldValues: NO_VALUES,
    onChange: setSignature,
  });
  const save = useMutation({
    mutationFn: () =>
      client.accounts.update(account.id, {
        displayName,
        // Pusty edytor to nadal akapit
        signature: editorText(signature) ? signature : "",
      }),
    onSuccess: (saved) => {
      queryClient.setQueryData<MailAccount[]>(["accounts"], (accounts) =>
        accounts?.map((item) => (item.id === saved.id ? saved : item)),
      );
      toast({ tone: "success", title: MAILBOX_SAVED_TOAST });
      onClose();
    },
  });
  const missing = missingFields({ text: "", html: signature });
  const invalid =
    signature.length > MAX_SIGNATURE_LENGTH
      ? MAILBOX_SIGNATURE_TOO_LONG
      : missing.length
        ? missingFieldsProblem(missing, "zapisaniem")
        : null;
  const problem = invalid ?? (save.error ? errorMessage(save.error) : null);

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!invalid && !save.isPending) save.mutate();
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title="Nazwa nadawcy i podpis"
      description={account.email}
      className="max-w-2xl"
    >
      <form className="flex flex-col gap-4" onSubmit={submit}>
        {suggestion ? (
          <p className="text-sm text-text-secondary">Firma ma wspólny podpis. Zapisz go albo zmień po swojemu.</p>
        ) : null}
        <TextField
          label="Nazwa nadawcy"
          hint={MAILBOX_SENDER_NAME_HINT}
          placeholder={MAILBOX_SENDER_NAME_PLACEHOLDER}
          maxLength={120}
          value={displayName}
          onChange={({ target }) => setDisplayName(target.value)}
        />
        <ContentField
          editor={editor}
          label="Podpis"
          hint={MAILBOX_SIGNATURE_HINT}
          action={
            companySignature && !suggestion ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  editor.commands.setContent(forPerson(companySignature), { emitUpdate: true });
                  editor.commands.focus("end");
                }}
              >
                Wstaw podpis firmowy
              </Button>
            ) : null
          }
        />
        {problem ? (
          <p role="alert" className="text-sm text-danger">
            {problem}
          </p>
        ) : null}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose}>
            Anuluj
          </Button>
          <Button type="submit" variant="primary" disabled={invalid !== null || save.isPending}>
            {save.isPending ? "Zapisywanie…" : "Zapisz"}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
