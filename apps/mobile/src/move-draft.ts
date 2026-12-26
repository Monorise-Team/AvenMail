import { ApiError } from "@aven/client";
import {
  afterSave,
  draftToSave,
  isStored,
  previewType,
  swapSignatureText,
  type Draft,
  type DraftAttachment,
} from "@aven/client/display";
import type { AttachmentRef, DraftRequest, DraftResult, MailAccount, MessageRef } from "@aven/contracts";

export const LEFTOVER_DRAFT_WARNING =
  "Poprzednia wersja robocza została w dotychczasowej skrzynce. Możesz ją usunąć ręcznie.";

export type MoveDraftResult = { ok: true; draft: Draft; warning?: string } | { ok: false; error: string };

export interface MoveDraftOptions {
  draft: Draft;
  previousAccount: Pick<MailAccount, "signature">;
  nextAccount: Pick<MailAccount, "signature">;
  download: (ref: AttachmentRef) => Promise<ArrayBuffer>;
  saveDraft: (input: DraftRequest, files: Blob[]) => Promise<DraftResult>;
  deleteDraft: (ref: MessageRef) => Promise<unknown>;
  toFile: (content: Uint8Array, name: string, type: string) => Blob;
  describeError: (error: unknown) => string;
}

/** Czy zmiana skrzynki wymaga zapisu wersji roboczej i przeniesienia załączników na serwerze poczty. */
export const needsDraftMove = (draft: Draft): boolean =>
  Boolean(draft.saved) || draft.attachments.some((attachment) => "ref" in attachment);

/**
 * Przenosi wersję roboczą do innej skrzynki: najpierw pobiera pliki po kolei do pamięci, potem zapisuje
 * wiadomość w nowej skrzynce i dopiero po sukcesie usuwa poprzednią wersję. Przy błędzie stara zostaje.
 */
export async function moveDraft({
  draft,
  previousAccount,
  nextAccount,
  download,
  saveDraft,
  deleteDraft,
  toFile,
  describeError,
}: MoveDraftOptions): Promise<MoveDraftResult> {
  try {
    const attachments: DraftAttachment[] = [];
    for (const attachment of draft.attachments) {
      if ("file" in attachment) {
        attachments.push(attachment);
        continue;
      }
      const { name, size, origin, ref } = attachment;
      if (origin && !isStored(origin)) {
        attachments.push({ name, size, origin, file: origin });
        continue;
      }
      const content = await download(ref);
      const type = previewType({ name, contentType: "" }) ?? "application/octet-stream";
      const file = toFile(new Uint8Array(content), name, type);
      attachments.push({ name, size, origin: file, file });
    }

    const candidate: Draft = {
      ...draft,
      text: draft.html === undefined ? swapSignatureText(draft.text, previousAccount, nextAccount) : draft.text,
      attachments,
      saved: undefined,
    };
    const ready = draftToSave(candidate);
    if ("problem" in ready) return { ok: false, error: ready.problem };

    const saved = await saveDraft(ready.input, ready.files);
    const moved = afterSave(candidate, candidate, saved);

    if (draft.saved) {
      try {
        await deleteDraft(draft.saved);
      } catch (error) {
        if (!(error instanceof ApiError && error.code === "NOT_FOUND")) {
          return { ok: true, draft: moved, warning: LEFTOVER_DRAFT_WARNING };
        }
      }
    }
    return { ok: true, draft: moved };
  } catch (error) {
    return { ok: false, error: describeError(error) };
  }
}
