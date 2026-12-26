"use client";

import {
  editorText,
  errorMessage,
  MAILBOX_SAVED_TOAST,
  MAILBOX_SENDER_NAME_HINT,
  MAILBOX_SENDER_NAME_PLACEHOLDER,
  MAILBOX_SIGNATURE_HINT,
  MAILBOX_SIGNATURE_PLACEHOLDER,
  MAILBOX_SIGNATURE_TOO_LONG,
} from "@aven/client/display";
import { MAX_SIGNATURE_LENGTH, type MailAccount } from "@aven/contracts";
import { Button, Dialog, TextField, useToast } from "@monorise-team/ui";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useId, useState, type FormEvent } from "react";
import { useMailClient } from "../lib/context.js";
import { cleanSignature } from "../lib/html.js";
import { RichText, useRichEditor } from "./RichText.js";

/** Nazwa nadawcy i podpis skrzynki. Hasła i serwerów tu nie ma, bo zmiana nie łączy się z serwerem poczty. */
export function MailboxDialog({ account, onClose }: { account: MailAccount; onClose: () => void }) {
  const { client } = useMailClient();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const signatureLabel = useId();
  const [displayName, setDisplayName] = useState(account.displayName ?? "");
  const [signature, setSignature] = useState(() => cleanSignature(account.signature ?? ""));
  const editor = useRichEditor({
    content: signature,
    label: "Podpis",
    placeholder: MAILBOX_SIGNATURE_PLACEHOLDER,
    images: false,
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
  const tooLong = signature.length > MAX_SIGNATURE_LENGTH;
  const problem = tooLong ? MAILBOX_SIGNATURE_TOO_LONG : save.error ? errorMessage(save.error) : null;

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!tooLong && !save.isPending) save.mutate();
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
        <TextField
          label="Nazwa nadawcy"
          hint={MAILBOX_SENDER_NAME_HINT}
          placeholder={MAILBOX_SENDER_NAME_PLACEHOLDER}
          maxLength={120}
          value={displayName}
          onChange={({ target }) => setDisplayName(target.value)}
        />
        <div className="flex flex-col gap-1.5" role="group" aria-labelledby={signatureLabel}>
          <span id={signatureLabel} className="text-sm text-text-secondary">
            Podpis
          </span>
          <RichText editor={editor} className="h-[clamp(7rem,28vh,16rem)]" />
          <p className="text-xs text-text-tertiary">{MAILBOX_SIGNATURE_HINT}</p>
        </div>
        {problem ? (
          <p role="alert" className="text-sm text-danger">
            {problem}
          </p>
        ) : null}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose}>
            Anuluj
          </Button>
          <Button type="submit" variant="primary" disabled={tooLong || save.isPending}>
            {save.isPending ? "Zapisywanie…" : "Zapisz"}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
