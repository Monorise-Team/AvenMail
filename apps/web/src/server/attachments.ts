import "server-only";
import {
  CLIENT_VERSION_HEADER,
  DraftForm,
  DraftRequest,
  MAX_ATTACHMENTS_BYTES,
  SendForm,
  SendRequest,
  type AttachmentRef,
} from "@aven/contracts";
import { getAttachments, type AttachmentContent, type MailboxConfig } from "@aven/mail-engine";
import type { NextRequest } from "next/server";
import type { z } from "zod";
import { ApiFailure, readJson } from "./api";
import { isMobileClient } from "./client-version";
import { policy } from "./mailboxes";

/*
 * Pliki w wiadomościach są w pamięci tylko na czas jednego żądania: bez bazy, magazynu plików i logów (ADR-0088).
 */

const MB = 1024 * 1024;

/** Całe żądanie wysłania: pliki, treść do miliona znaków i nagłówki części. Next.js przepuszcza nieco więcej. */
const SEND_BODY_LIMIT = MAX_ATTACHMENTS_BYTES + 5 * MB;

const tooLarge = () =>
  new ApiFailure(413, "PAYLOAD_TOO_LARGE", `Załączniki mogą mieć razem najwyżej ${MAX_ATTACHMENTS_BYTES / MB} MB`);

export function assertAttachmentsSize(attachments: readonly AttachmentContent[]): void {
  if (attachments.reduce((sum, { content }) => sum + content.length, 0) > MAX_ATTACHMENTS_BYTES) throw tooLarge();
}

/** Czyta treść żądania i przerywa po przekroczeniu limitu, także gdy klient nie podał wielkości. */
async function readBody(request: NextRequest): Promise<Buffer<ArrayBuffer>> {
  if (Number(request.headers.get("content-length")) > SEND_BODY_LIMIT) throw tooLarge();
  const chunks: Uint8Array[] = [];
  let size = 0;
  const reader = request.body?.getReader();
  while (reader) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > SEND_BODY_LIMIT) {
      await reader.cancel().catch(() => undefined);
      throw tooLarge();
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks);
}

// Znaki sterujące i odwracające kierunek tekstu ukrywają prawdziwe rozszerzenie; `Cs` to połówka znaku bez pary
const HIDDEN_CHARACTERS = /[\p{Cc}\p{Cf}\p{Cs}\u2028\u2029]/gu;

/** Sama nazwa pliku, bez ścieżki i niewidocznych znaków; z długiej zostaje koniec, bo ma rozszerzenie. */
export function safeFileName(name: string | null | undefined): string {
  const base = (name ?? "").normalize("NFC").replace(HIDDEN_CHARACTERS, "").split(/[/\\]/).at(-1)!;
  return [...base.trim()].slice(-200).join("") || "załącznik";
}

const CONTENT_TYPE = /^[a-z0-9][a-z0-9!#$&^_.+-]*\/[a-z0-9][a-z0-9!#$&^_.+-]*$/i;

/** Typ pliku od nadawcy albo z telefonu; niepoprawny i złożony (`multipart/…`) zamienia na zwykły plik. */
const safeContentType = (type: string): string =>
  CONTENT_TYPE.test(type) && !type.toLowerCase().startsWith("multipart/") ? type : "application/octet-stream";

/** Expo zapisuje nazwę pliku w formularzu przez `encodeURIComponent`, a przeglądarki i Tauri wprost. */
function mobileFileName(name: string): string {
  try {
    return decodeURIComponent(name);
  } catch {
    return name;
  }
}

/** Wiadomość albo wersja robocza: JSON albo `multipart/form-data` z polem `message` i plikami `files`. */
async function readComposedRequest<T extends z.ZodType, F extends z.ZodType<{ message: z.output<T>; files: File[] }>>(
  request: NextRequest,
  jsonSchema: T,
  formSchema: F,
): Promise<{ message: z.output<T>; files: AttachmentContent[] }> {
  const contentType = request.headers.get("content-type") ?? "";
  if (!contentType.toLowerCase().startsWith("multipart/form-data")) {
    return { message: jsonSchema.parse(await readJson(request)), files: [] };
  }
  const body = await readBody(request);
  let fields: { message: unknown; files: unknown[] };
  try {
    const form = await new Response(body, { headers: { "content-type": contentType } }).formData();
    fields = { message: JSON.parse(String(form.get("message"))), files: form.getAll("files") };
  } catch {
    throw new ApiFailure(422, "VALIDATION_FAILED", "Niepoprawna treść multipart/form-data");
  }
  const { message, files } = formSchema.parse(fields);
  const fromPhone = isMobileClient(request.headers.get(CLIENT_VERSION_HEADER));
  return {
    message,
    files: await Promise.all(
      files.map(async (file) => ({
        filename: safeFileName(fromPhone ? mobileFileName(file.name) : file.name),
        contentType: safeContentType(file.type),
        content: Buffer.from(await file.arrayBuffer()),
      })),
    ),
  };
}

/** Wiadomość do wysłania: JSON albo `multipart/form-data` z polem `message` i plikami `files`. */
export const readSendRequest = (request: NextRequest) => readComposedRequest(request, SendRequest, SendForm);

/** Wersja robocza do zapisania: JSON albo `multipart/form-data` z polem `message` i plikami `files`. */
export const readDraftRequest = (request: NextRequest) => readComposedRequest(request, DraftRequest, DraftForm);

/** Pliki z wiadomości, które już są w skrzynce, w kolejności `refs`; każdą wiadomość czytamy raz. */
export async function storedAttachments(
  mailbox: MailboxConfig,
  refs: readonly AttachmentRef[],
): Promise<AttachmentContent[]> {
  const found = new Map<AttachmentRef, AttachmentContent>();
  for (const { folder, uid } of refs) {
    const group = refs.filter((ref) => ref.folder === folder && ref.uid === uid && !found.has(ref));
    if (!group.length) continue;
    const contents = await getAttachments(mailbox, policy(), { folder, uid, ids: group.map(({ id }) => id) });
    group.forEach((ref, index) => found.set(ref, contents[index]!));
  }
  return refs.map((ref) => found.get(ref)!);
}

/** Plik do pobrania. Nigdy nie otwiera się na stronie AvenMail, bo może to być HTML albo SVG od obcej osoby. */
export function attachmentResponse({ filename, contentType, content }: AttachmentContent): Response {
  const name = safeFileName(filename);
  const encoded = encodeURIComponent(name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  return new Response(new Uint8Array(content), {
    headers: {
      "Content-Type": safeContentType(contentType),
      "Content-Length": String(content.length),
      "Content-Disposition": `attachment; filename="${name.replace(/[^\x20-\x7e]|["\\]/g, "_")}"; filename*=UTF-8''${encoded}`,
      "Content-Security-Policy": "default-src 'none'; sandbox",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
