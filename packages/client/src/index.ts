/**
 * Typowany klient API AvenMail dla przeglądarki, komputera (Tauri) i telefonu (Expo). Przeglądarka używa
 * ciasteczka sesji (BFF, ADR-0050), aplikacje tokenu z systemowego sejfu (`getToken`).
 */
import {
  API_PREFIX,
  CLIENT_VERSION_HEADER,
  MOBILE_CLIENT_ID,
  type ApiErrorBody,
  type ApiResponse,
  type BatchRequest,
  type BatchResult,
  type Capabilities,
  type CompanySignature,
  type CompanySignatureUpdate,
  type Contact,
  type CreateFolderRequest,
  type CreateTemplateRequest,
  type DraftRequest,
  type DraftResult,
  type ErrorCode,
  type FilesPage,
  type NewsletterList,
  type FlagsRequest,
  type Folder,
  type FolderMessagesRequest,
  type FolderRef,
  type Health,
  type InvitationAnswer,
  type InvitationAnswerResult,
  type MailAccount,
  type MailAccountInput,
  type MailAccountUpdate,
  type MailTemplate,
  type Me,
  type Message,
  type MessageDetails,
  type MessagePage,
  type MessageRef,
  type MoveRequest,
  type SendRequest,
  type SendResult,
  type SupportMailbox,
  type ThreadMessage,
  type TrustedSender,
  type UpdateFolderRequest,
  type UpdateTemplateRequest,
} from "@aven/contracts";

export class ApiError extends Error {
  readonly code: ErrorCode;
  readonly status: number;
  readonly details: ApiErrorBody["details"];

  constructor(status: number, body: ApiErrorBody) {
    super(body.message);
    this.name = "ApiError";
    this.code = body.code;
    this.status = status;
    this.details = body.details;
  }
}

const noConnection = () =>
  new ApiError(0, { code: "INTERNAL_ERROR", message: "Brak połączenia z serwerem AvenMail", details: [] });

export interface ClientOptions {
  /** Adres serwera, np. `https://aven.monorise.studio`; pusty w przeglądarce (ten sam adres). */
  baseUrl?: string;
  /** Token aplikacji na komputer i telefon; przeglądarka go nie ma (ciasteczko). */
  getToken?: () => string | null | Promise<string | null>;
  /** Wersja aplikacji na telefon, np. `1.2.0`; serwer zatrzymuje wersje z luką (`CLIENT_VERSION_UNSUPPORTED`). */
  mobileVersion?: string;
  fetch?: typeof fetch;
}

export type AvenClient = ReturnType<typeof createClient>;

export function createClient({ baseUrl = "", getToken, mobileVersion, fetch: fetchImpl = fetch }: ClientOptions = {}) {
  /** Odpowiedź serwera; brak połączenia to `ApiError` ze statusem 0. */
  async function call(method: string, path: string, accept: string, body?: unknown): Promise<Response> {
    const form = typeof FormData !== "undefined" && body instanceof FormData ? body : null;
    const headers: Record<string, string> = { Accept: accept };
    // Przy plikach `Content-Type` z granicą części dopisuje samo `fetch`
    if (body !== undefined && !form) headers["Content-Type"] = "application/json";
    if (mobileVersion) headers[CLIENT_VERSION_HEADER] = `${MOBILE_CLIENT_ID}/${mobileVersion}`;
    try {
      // Aplikacja mogła właśnie odświeżać token, a nieudane odświeżenie to dla osoby też brak połączenia
      const token = getToken ? await getToken() : null;
      if (token) headers.Authorization = `Bearer ${token}`;
      return await fetchImpl(`${baseUrl}${API_PREFIX}${path}`, {
        method,
        headers,
        body: form ?? (body === undefined ? undefined : JSON.stringify(body)),
        credentials: getToken ? "omit" : "same-origin",
      });
    } catch {
      throw noConnection();
    }
  }

  /** Dane z koperty `{ data, meta, error }`. */
  async function unwrap<T>(response: Response): Promise<T> {
    const payload = (await response.json().catch(() => null)) as ApiResponse<T> | null;
    if (!response.ok || !payload || payload.error) {
      throw new ApiError(
        response.status,
        payload?.error ?? { code: "INTERNAL_ERROR", message: `Błąd serwera (${response.status})`, details: [] },
      );
    }
    return payload.data as T;
  }

  const request = async <T>(method: string, path: string, body?: unknown): Promise<T> =>
    unwrap<T>(await call(method, path, "application/json", body));

  const account = (id: string) => `/accounts/${encodeURIComponent(id)}`;
  const template = (id: string) => `/templates/${encodeURIComponent(id)}`;
  const message = (id: string, folder: string, uid: number) =>
    `${account(id)}/messages/${uid}?folder=${encodeURIComponent(folder)}`;
  const composedBody = (input: SendRequest | DraftRequest, files: readonly Blob[]) => {
    if (!files.length) return input;
    const form = new FormData();
    form.append("message", JSON.stringify(input));
    for (const file of files) form.append("files", file);
    return form;
  };

  return {
    /** Stan serwera; za stara aplikacja na telefon dostaje tu `CLIENT_VERSION_UNSUPPORTED` jeszcze przed logowaniem. */
    health: () => request<Health>("GET", "/health"),
    session: {
      /** Profil w przeglądarce; aplikacje z tokenem dostają tu 403. */
      me: () => request<Me>("GET", "/me"),
      /** Możliwości osoby dla aplikacji na komputer i telefon; profil osoby i firmy czytają one z Core API. */
      capabilities: () => request<Capabilities>("GET", "/me/capabilities"),
      /**
       * Wylogowanie w przeglądarce (BFF): serwer kończy sesję i unieważnia token w Core. Odpowiedź to
       * przekierowanie, którego nie śledzimy; potem wystarczy ponownie zapytać o `me`.
       */
      signOut: async () => {
        await fetchImpl(`${baseUrl}/api/auth/sign-out`, {
          method: "POST",
          credentials: "same-origin",
          redirect: "manual",
        });
      },
    },
    support: {
      /** Skrzynki firmy dla operatora Monorise w trybie wsparcia (ADR-0119); osoba z firmy dostaje 403. */
      mailboxes: () => request<SupportMailbox[]>("GET", "/support/mailboxes"),
    },
    accounts: {
      list: () => request<MailAccount[]>("GET", "/accounts"),
      test: (input: MailAccountInput) => request<{ ok: true }>("POST", "/accounts/test", input),
      create: (input: MailAccountInput) => request<MailAccount>("POST", "/accounts", input),
      /** Nazwa nadawcy i podpis; hasło i serwery zostają. */
      update: (id: string, input: MailAccountUpdate) => request<MailAccount>("PATCH", account(id), input),
      remove: (id: string) => request<null>("DELETE", account(id)),
    },
    /** Szablony osobiste i firmowe (ADR-0129). */
    templates: {
      list: () => request<MailTemplate[]>("GET", "/templates"),
      create: (input: CreateTemplateRequest) => request<MailTemplate>("POST", "/templates", input),
      update: (id: string, input: UpdateTemplateRequest) => request<MailTemplate>("PATCH", template(id), input),
      remove: (id: string) => request<null>("DELETE", template(id)),
    },
    /** Wzór podpisu całej firmy; pusty napis go usuwa. */
    companySignature: {
      get: () => request<CompanySignature>("GET", "/company-signature"),
      set: (input: CompanySignatureUpdate) => request<CompanySignature>("PUT", "/company-signature", input),
    },
    /** Nadawcy, od których osoba zawsze chce widzieć obrazy z internetu. */
    trustedSenders: {
      list: () => request<TrustedSender[]>("GET", "/trusted-senders"),
      add: (address: string) => request<TrustedSender>("POST", "/trusted-senders", { address }),
      remove: (id: string) => request<null>("DELETE", `/trusted-senders/${encodeURIComponent(id)}`),
      clear: () => request<null>("DELETE", "/trusted-senders"),
    },
    mail: {
      folders: (id: string) => request<Folder[]>("GET", `${account(id)}/folders`),
      createFolder: (id: string, input: CreateFolderRequest) =>
        request<FolderRef>("POST", `${account(id)}/folders`, input),
      /** Zmienia nazwę folderu albo przenosi go razem z podfolderami; zwraca nową ścieżkę. */
      updateFolder: (id: string, input: UpdateFolderRequest) =>
        request<FolderRef>("PATCH", `${account(id)}/folders`, input),
      /** Usuwa folder z podfolderami; wiadomości trafiają do Kosza, jeśli skrzynka go ma. */
      deleteFolder: (id: string, folder: string) =>
        request<null>("DELETE", `${account(id)}/folders?folder=${encodeURIComponent(folder)}`),
      /** Oznacza wszystkie wiadomości folderu jako przeczytane albo opróżnia Kosz lub Spam. */
      changeFolderMessages: (id: string, input: FolderMessagesRequest) =>
        request<null>("POST", `${account(id)}/folders/messages`, input),
      messages: (id: string, folder: string, page = 1, pageSize = 50) =>
        request<MessagePage>(
          "GET",
          `${account(id)}/messages?folder=${encodeURIComponent(folder)}&page=${page}&pageSize=${pageSize}`,
        ),
      /** Wyszukuje wiadomości w folderze; POST, żeby szukany tekst nie trafiał do adresu URL ani logów. */
      search: (id: string, folder: string, query: string, page = 1, pageSize = 50) =>
        request<MessagePage>("POST", `${account(id)}/messages/search`, { folder, query, page, pageSize }),
      /** Strona spisu plików; bez `folder` z Odebranych, Wysłanych i Archiwum razem. */
      files: (id: string, { folder, since, page = 1 }: { folder?: string; since?: string; page?: number } = {}) => {
        const query = new URLSearchParams({ page: String(page), ...(folder && { folder }), ...(since && { since }) });
        return request<FilesPage>("GET", `${account(id)}/attachments?${query.toString()}`);
      },
      /** Nadawcy newsletterów z folderu, z wiadomości od podanego dnia; bez treści wiadomości. */
      newsletters: (id: string, { folder, since }: { folder: string; since?: string }) => {
        const query = new URLSearchParams({ folder, ...(since && { since }) });
        return request<NewsletterList>("GET", `${account(id)}/newsletters?${query.toString()}`);
      },
      message: (id: string, folder: string, uid: number) => request<Message>("GET", message(id, folder, uid)),
      /** Wiadomości tej samej rozmowy ze skrzynki, od najstarszej do najnowszej. */
      thread: (id: string, folder: string, uid: number) =>
        request<ThreadMessage[]>("GET", `${account(id)}/messages/${uid}/thread?folder=${encodeURIComponent(folder)}`),
      /** Szczegóły nagłówków i wynik sprawdzenia nadawcy (bez treści wiadomości). */
      messageDetails: (id: string, folder: string, uid: number) =>
        request<MessageDetails>("GET", `${account(id)}/messages/${uid}/details?folder=${encodeURIComponent(folder)}`),
      /** Surowe źródło wiadomości (.eml) jako bajty. */
      messageSource: async (id: string, folder: string, uid: number): Promise<ArrayBuffer> => {
        const path = `${account(id)}/messages/${uid}/source?folder=${encodeURIComponent(folder)}`;
        const response = await call("GET", path, "*/*");
        if (!response.ok) return unwrap<never>(response);
        return response.arrayBuffer().catch(() => {
          throw noConnection();
        });
      },
      /** Prośba o wypisanie z listy mailingowej, gdy wiadomość ma sposób `request`. */
      unsubscribe: (id: string, folder: string, uid: number) =>
        request<null>("POST", `${account(id)}/messages/${uid}/unsubscribe?folder=${encodeURIComponent(folder)}`),
      /** Odpowiedź na zaproszenie na spotkanie (iMIP `REPLY`). */
      answerInvitation: (id: string, folder: string, uid: number, answer: InvitationAnswer) =>
        request<InvitationAnswerResult>(
          "POST",
          `${account(id)}/messages/${uid}/invitation?folder=${encodeURIComponent(folder)}`,
          { answer },
        ),
      /** Jedno działanie na wielu wiadomościach z folderu; najwyżej `MAX_BATCH` naraz. */
      change: (id: string, input: BatchRequest) => request<BatchResult>("POST", `${account(id)}/messages/batch`, input),
      setFlags: (id: string, folder: string, uid: number, flags: FlagsRequest) =>
        request<null>("PATCH", message(id, folder, uid), flags),
      move: (id: string, folder: string, uid: number, to: MoveRequest["to"]) =>
        request<null>("POST", `${account(id)}/messages/${uid}/move?folder=${encodeURIComponent(folder)}`, { to }),
      remove: (id: string, folder: string, uid: number) =>
        request<{ permanently: boolean }>("DELETE", message(id, folder, uid)),
      /** Zawartość pliku z wiadomości; `attachmentId` to `Attachment.id`. */
      attachment: async (id: string, folder: string, uid: number, attachmentId: string): Promise<ArrayBuffer> => {
        const path = `${account(id)}/messages/${uid}/attachments/${encodeURIComponent(attachmentId)}`;
        const response = await call("GET", `${path}?folder=${encodeURIComponent(folder)}`, "*/*");
        if (!response.ok) return unwrap<never>(response);
        return response.arrayBuffer().catch(() => {
          throw noConnection();
        });
      },
      /** Wysyła wiadomość; `files` to nowe pliki z urządzenia, a pliki ze skrzynki są w `input.attachments`. */
      send: (id: string, input: SendRequest, files: readonly Blob[] = []) =>
        request<SendResult>("POST", `${account(id)}/send`, composedBody(input, files)),
      /** Zapisuje wersję roboczą na serwerze poczty (IMAP); `files` to nowe pliki z urządzenia. */
      saveDraft: (id: string, input: DraftRequest, files: readonly Blob[] = []) =>
        request<DraftResult>("POST", `${account(id)}/drafts`, composedBody(input, files)),
      /** Usuwa zapisaną wersję roboczą z folderu wersji roboczych. */
      deleteDraft: (id: string, ref: MessageRef) =>
        request<null>("DELETE", `${account(id)}/drafts/${ref.uid}?folder=${encodeURIComponent(ref.folder)}`),
      /** Podpowiedzi adresów z kopert Wysłanych i Odebranych tej skrzynki. */
      contacts: (id: string) => request<Contact[]>("GET", `${account(id)}/contacts`),
    },
  };
}

export type {
  Attachment,
  AuthenticationCheck,
  AuthenticationStatus,
  Capabilities,
  CompanySignature,
  Contact,
  CreateTemplateRequest,
  DraftRequest,
  DraftResult,
  Folder,
  Invitation,
  InvitationAnswer,
  InvitationAnswerRequest,
  InvitationAnswerResult,
  InvitationAttendee,
  MailAccount,
  MailAccountInput,
  MailAccountUpdate,
  MailTemplate,
  Me,
  Message,
  MessageAuthentication,
  MessageDetails,
  MessagePage,
  MessageRef,
  MessageSummary,
  SupportMailbox,
  TemplateField,
  TemplateScope,
  ThreadMessage,
  TrustedSender,
  UpdateTemplateRequest,
} from "@aven/contracts";

export { profileFromCore, type CoreProfile } from "./profile.js";
