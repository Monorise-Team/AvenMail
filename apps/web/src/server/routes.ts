/**
 * Katalog ścieżek API AvenMail (`/api/v1/*`): jedno źródło prawdy dla generatora OpenAPI 3.1
 * (`openapi.ts`) i testów zgodności z kontraktem produktu (ADR-0044, ADR-0046).
 *
 * Moduł celowo nie importuje `server-only` i używa wyłącznie składni usuwalnej typów TypeScript,
 * dzięki czemu Node 24 uruchamia generator OpenAPI bez dodatkowego kompilatora.
 */
import {
  API_PREFIX,
  AttachmentId,
  BatchRequest,
  BatchResult,
  Capabilities,
  ContactsList,
  CreateFolderRequest,
  DeleteMessageResult,
  DraftForm,
  DraftRequest,
  DraftResult,
  EmptyResult,
  FilesPage,
  NewsletterList,
  FlagsRequest,
  FolderMessagesRequest,
  FolderRef,
  FoldersList,
  Health,
  InvitationAnswerRequest,
  InvitationAnswerResult,
  MailAccount,
  MailAccountInput,
  MailAccountUpdate,
  MailAccountsList,
  Me,
  Message,
  MessageDetails,
  MessagePage,
  MoveRequest,
  SearchRequest,
  SendForm,
  SendRequest,
  SendResult,
  SupportMailboxesList,
  TestAccountResult,
  ThreadMessagesList,
  UpdateFolderRequest,
  type ErrorCode,
} from "@aven/contracts";
import { z } from "zod";

export type HttpMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

export type RouteTag = "System" | "Session" | "Accounts" | "Mail" | "Support";

/**
 * Wymagane uwierzytelnienie trasy:
 * - `false`: publiczna (bez tokenu i bez sesji),
 * - `"session"`: wyłącznie sesja BFF przeglądarki w ciasteczku `HttpOnly`,
 * - `"user"`: token użytkownika `Bearer` albo sesja BFF przeglądarki.
 */
export type RouteAuth = false | "session" | "user";

export interface TagDefinition {
  name: RouteTag;
  description: string;
}

export const TAGS: readonly TagDefinition[] = [
  { name: "System", description: "Stan usługi AvenMail." },
  { name: "Session", description: "Dane zalogowanej osoby, firmy i możliwości widoczne w aplikacjach." },
  { name: "Accounts", description: "Podłączone skrzynki pocztowe osoby (IMAP i SMTP)." },
  { name: "Mail", description: "Foldery, wiadomości i wysyłka poczty przez serwer AvenMail." },
  { name: "Support", description: "Widoki operatora Monorise w trybie wsparcia, za zgodą Ownera (ADR-0119)." },
];

export type SuccessStatus = 200 | 201 | 204;
export type ErrorStatus = 401 | 403 | 404 | 409 | 413 | 422 | 426 | 429 | 500 | 502 | 503 | 504;
export type RouteErrors = Partial<Record<ErrorStatus, readonly ErrorCode[]>>;

export interface ParameterDefinition {
  name: string;
  in: "path" | "query";
  required: boolean;
  description: string;
  schema: z.ZodType;
}

export interface RouteDefinition {
  method: HttpMethod;
  /** Ścieżka w formacie OpenAPI (np. `/api/v1/accounts/{id}`). */
  path: string;
  operationId: string;
  tag: RouteTag;
  summary: string;
  description?: string;
  auth: RouteAuth;
  /** Kod odpowiedzi sukcesu. */
  successStatus: SuccessStatus;
  /** Czy odpowiedź sukcesu jest owinięta w kopertę `{ data, meta, error }` (nie dotyczy 204). */
  envelope: boolean;
  /** Parametry ścieżki (`path`) i zapytania (`query`). */
  parameters?: readonly ParameterDefinition[];
  /** Nazwa i schemat treści żądania (dla POST/PUT/PATCH). */
  requestBodySchemaName?: string;
  requestBodySchema?: z.ZodType;
  requestBodyRequired?: boolean;
  requestBodyDescription?: string;
  /** Ta sama treść z plikami, jako `multipart/form-data`. */
  requestFormSchemaName?: string;
  requestFormSchema?: z.ZodType;
  /** Odpowiedzią jest plik, a nie JSON. */
  fileResponse?: boolean;
  /** Nazwa schematu danych w `components/schemas` (brak przy 204 i pliku). */
  dataSchemaName?: string;
  dataSchema?: z.ZodType;
  /** Nazwa schematu odpowiedzi w `components/schemas` dla odpowiedzi z kopertą (np. `MeResponse`). */
  responseSchemaName?: string;
  responseDescription: string;
  errors: RouteErrors;
}

const UuidSchema = z.uuid();
const FolderPathSchema = z.string().min(1).max(1000);
const MessageUidSchema = z.number().int().positive();
const PageNumberSchema = z.number().int().min(1).max(100000);
const PageSizeSchema = z.number().int().min(1).max(100);

const ACCOUNT_ID_PARAM: ParameterDefinition = {
  name: "id",
  in: "path",
  required: true,
  description: "Identyfikator podłączonej skrzynki pocztowej (UUID).",
  schema: UuidSchema,
};

const MESSAGE_UID_PARAM: ParameterDefinition = {
  name: "uid",
  in: "path",
  required: true,
  description: "Numer UID wiadomości w folderze IMAP.",
  schema: MessageUidSchema,
};

const REQUIRED_FOLDER_QUERY_PARAM: ParameterDefinition = {
  name: "folder",
  in: "query",
  required: true,
  description: "Ścieżka folderu IMAP (np. `INBOX`).",
  schema: FolderPathSchema,
};

export const ROUTES = {
  getHealth: {
    method: "GET",
    path: `${API_PREFIX}/health`,
    operationId: "getHealth",
    tag: "System",
    summary: "Stan usługi AvenMail",
    description: "Publiczna kontrola zdrowia serwera API bez sprawdzania bazy danych, skrzynek i MonoriseCore.",
    auth: false,
    successStatus: 200,
    envelope: true,
    dataSchemaName: "Health",
    dataSchema: Health,
    responseSchemaName: "HealthResponse",
    responseDescription: "Usługa działa.",
    errors: {
      500: ["INTERNAL_ERROR"],
    },
  },
  getMe: {
    method: "GET",
    path: `${API_PREFIX}/me`,
    operationId: "getMe",
    tag: "Session",
    summary: "Zalogowana osoba, firma i możliwości w AvenMail",
    description:
      "Zwraca profil osoby i firmy pobrany z MonoriseCore (`GET /core/v1/me`) oraz pole `capabilities` wyliczone " +
      "z migawki uprawnień produktu `avenmail`. Dostępne wyłącznie przez sesję BFF przeglądarki (ciasteczko); " +
      "wywołania z tokenem Bearer otrzymują `403 PERMISSION_DENIED`, bo profil osoby i firmy pobierają bezpośrednio z Core API. " +
      "W trybie wsparcia (ADR-0119) pole `support` podaje koniec dostępu, a `account.email` jest puste.",
    auth: "session",
    successStatus: 200,
    envelope: true,
    dataSchemaName: "Me",
    dataSchema: Me,
    responseSchemaName: "MeResponse",
    responseDescription: "Profil zalogowanej osoby, firma i możliwości w interfejsie.",
    errors: {
      401: ["UNAUTHENTICATED"],
      403: ["PERMISSION_DENIED"],
      500: ["INTERNAL_ERROR"],
      503: ["INTERNAL_ERROR"],
    },
  },

  getMyCapabilities: {
    method: "GET",
    path: `${API_PREFIX}/me/capabilities`,
    operationId: "getMyCapabilities",
    tag: "Session",
    summary: "Możliwości zalogowanej osoby w AvenMail",
    description:
      "Zwraca `capabilities` wyliczone z migawki uprawnień produktu `avenmail`, takie same jak w `GET /api/v1/me`. " +
      "Dla aplikacji na komputer i telefon, które profil osoby i firmy pobierają bezpośrednio z Core API. Osoba bez " +
      "włączonego AvenMail dostaje `hasProductAccess: false`.",
    auth: "user",
    successStatus: 200,
    envelope: true,
    dataSchemaName: "Capabilities",
    dataSchema: Capabilities,
    responseSchemaName: "CapabilitiesResponse",
    responseDescription: "Możliwości osoby w interfejsie.",
    errors: {
      401: ["UNAUTHENTICATED"],
      403: ["PERMISSION_DENIED"],
      426: ["CLIENT_VERSION_UNSUPPORTED"],
      500: ["INTERNAL_ERROR"],
      503: ["INTERNAL_ERROR"],
    },
  },

  // ── Skrzynki ──────────────────────────────────────────────────────────────

  listAccounts: {
    method: "GET",
    path: `${API_PREFIX}/accounts`,
    operationId: "listAccounts",
    tag: "Accounts",
    summary: "Lista podłączonych skrzynek osoby",
    description:
      "Zwraca skrzynki pocztowe zalogowanej osoby w jej firmie (bez haseł). Wymaga dostępu do produktu `avenmail` " +
      "oraz co najmniej jednego uprawnienia AvenMail.",
    auth: "user",
    successStatus: 200,
    envelope: true,
    dataSchemaName: "MailAccountsList",
    dataSchema: MailAccountsList,
    responseSchemaName: "MailAccountsListResponse",
    responseDescription: "Lista skrzynek pocztowych osoby.",
    errors: {
      401: ["UNAUTHENTICATED"],
      403: ["PRODUCT_ACCESS_REQUIRED", "PERMISSION_DENIED"],
      500: ["INTERNAL_ERROR"],
      503: ["INTERNAL_ERROR"],
    },
  },
  createAccount: {
    method: "POST",
    path: `${API_PREFIX}/accounts`,
    operationId: "createAccount",
    tag: "Accounts",
    summary: "Podłączenie nowej skrzynki pocztowej",
    description:
      "Weryfikuje połączenie IMAP i SMTP, szyfruje hasło i zapisuje skrzynkę osoby. Wymaga uprawnienia `avenmail.mailboxes.manage`.",
    auth: "user",
    successStatus: 201,
    envelope: true,
    requestBodySchemaName: "MailAccountInput",
    requestBodySchema: MailAccountInput,
    requestBodyRequired: true,
    requestBodyDescription: "Adres, hasło oraz ustawienia serwerów IMAP i SMTP.",
    dataSchemaName: "MailAccount",
    dataSchema: MailAccount,
    responseSchemaName: "MailAccountResponse",
    responseDescription: "Zapisana skrzynka pocztowa (bez hasła).",
    errors: {
      401: ["UNAUTHENTICATED"],
      403: ["PRODUCT_ACCESS_REQUIRED", "PERMISSION_DENIED"],
      422: ["VALIDATION_FAILED", "MAIL_AUTH_FAILED", "MAIL_HOST_NOT_ALLOWED"],
      429: ["RATE_LIMITED"],
      500: ["INTERNAL_ERROR"],
      502: ["MAIL_CONNECTION_FAILED"],
      503: ["INTERNAL_ERROR"],
      504: ["MAIL_TIMEOUT"],
    },
  },
  testAccount: {
    method: "POST",
    path: `${API_PREFIX}/accounts/test`,
    operationId: "testAccount",
    tag: "Accounts",
    summary: "Sprawdzenie połączenia ze skrzynką bez zapisywania",
    description:
      "Sprawdza logowanie do IMAP i SMTP bez zapisywania danych w bazie. Wymaga uprawnienia `avenmail.mailboxes.manage`.",
    auth: "user",
    successStatus: 200,
    envelope: true,
    requestBodySchemaName: "MailAccountInput",
    requestBodySchema: MailAccountInput,
    requestBodyRequired: true,
    requestBodyDescription: "Dane logowania i adresy serwerów IMAP oraz SMTP.",
    dataSchemaName: "TestAccountResult",
    dataSchema: TestAccountResult,
    responseSchemaName: "TestAccountResponse",
    responseDescription: "Połączenie ze skrzynką powiodło się.",
    errors: {
      401: ["UNAUTHENTICATED"],
      403: ["PRODUCT_ACCESS_REQUIRED", "PERMISSION_DENIED"],
      422: ["VALIDATION_FAILED", "MAIL_AUTH_FAILED", "MAIL_HOST_NOT_ALLOWED"],
      429: ["RATE_LIMITED"],
      500: ["INTERNAL_ERROR"],
      502: ["MAIL_CONNECTION_FAILED"],
      503: ["INTERNAL_ERROR"],
      504: ["MAIL_TIMEOUT"],
    },
  },
  updateAccount: {
    method: "PATCH",
    path: `${API_PREFIX}/accounts/{id}`,
    operationId: "updateAccount",
    tag: "Accounts",
    summary: "Zmiana nazwy nadawcy i podpisu skrzynki",
    description:
      "Zmienia nazwę nadawcy i podpis bez hasła i bez łączenia z serwerem poczty. Pusty napis usuwa wartość, " +
      "a pominięte pole zostaje bez zmian. Wymaga uprawnienia `avenmail.mail.send`.",
    auth: "user",
    successStatus: 200,
    envelope: true,
    parameters: [ACCOUNT_ID_PARAM],
    requestBodySchemaName: "MailAccountUpdate",
    requestBodySchema: MailAccountUpdate,
    requestBodyRequired: true,
    requestBodyDescription: "Nazwa nadawcy albo podpis (HTML), albo oba pola.",
    dataSchemaName: "MailAccount",
    dataSchema: MailAccount,
    responseSchemaName: "MailAccountResponse",
    responseDescription: "Skrzynka po zmianie (bez hasła).",
    errors: {
      401: ["UNAUTHENTICATED"],
      403: ["PRODUCT_ACCESS_REQUIRED", "PERMISSION_DENIED"],
      404: ["NOT_FOUND"],
      422: ["VALIDATION_FAILED"],
      500: ["INTERNAL_ERROR"],
      503: ["INTERNAL_ERROR"],
    },
  },
  deleteAccount: {
    method: "DELETE",
    path: `${API_PREFIX}/accounts/{id}`,
    operationId: "deleteAccount",
    tag: "Accounts",
    summary: "Odłączenie skrzynki pocztowej",
    description:
      "Usuwa konfigurację skrzynki z AvenMail (u dostawcy poczty zostaje bez zmian). Wymaga uprawnienia `avenmail.mailboxes.manage`.",
    auth: "user",
    successStatus: 200,
    envelope: true,
    parameters: [ACCOUNT_ID_PARAM],
    dataSchemaName: "EmptyResult",
    dataSchema: EmptyResult,
    responseSchemaName: "EmptyResponse",
    responseDescription: "Skrzynka została usunięta z AvenMail.",
    errors: {
      401: ["UNAUTHENTICATED"],
      403: ["PRODUCT_ACCESS_REQUIRED", "PERMISSION_DENIED"],
      404: ["NOT_FOUND"],
      500: ["INTERNAL_ERROR"],
      503: ["INTERNAL_ERROR"],
    },
  },

  // ── Poczta ────────────────────────────────────────────────────────────────

  listContacts: {
    method: "GET",
    path: `${API_PREFIX}/accounts/{id}/contacts`,
    operationId: "listContacts",
    tag: "Mail",
    summary: "Podpowiedzi kontaktów ze skrzynki",
    description:
      "Odczytuje w jednym połączeniu IMAP wyłącznie koperty (ENVELOPE) najnowszych wiadomości z folderów Wysłane " +
      "i Odebrane i zwraca posortowaną listę adresów do podpowiedzi przy pisaniu wiadomości (do 500 pozycji). " +
      "Nie zapisuje adresów w bazie ani logach. Wymaga uprawnień `avenmail.mail.read` i `avenmail.mail.send`.",
    auth: "user",
    successStatus: 200,
    envelope: true,
    parameters: [ACCOUNT_ID_PARAM],
    dataSchemaName: "ContactsList",
    dataSchema: ContactsList,
    responseSchemaName: "ContactsListResponse",
    responseDescription: "Lista kontaktów do podpowiedzi przy pisaniu wiadomości.",
    errors: {
      401: ["UNAUTHENTICATED"],
      403: ["PRODUCT_ACCESS_REQUIRED", "PERMISSION_DENIED"],
      404: ["NOT_FOUND"],
      422: ["MAIL_AUTH_FAILED", "MAIL_HOST_NOT_ALLOWED"],
      429: ["RATE_LIMITED"],
      500: ["INTERNAL_ERROR"],
      502: ["MAIL_CONNECTION_FAILED"],
      503: ["INTERNAL_ERROR"],
      504: ["MAIL_TIMEOUT"],
    },
  },
  listFolders: {
    method: "GET",
    path: `${API_PREFIX}/accounts/{id}/folders`,
    operationId: "listFolders",
    tag: "Mail",
    summary: "Lista folderów IMAP skrzynki",
    description:
      "Pobiera aktualną listę folderów i liczniki nieprzeczytanych wiadomości przez IMAP. Wymaga uprawnienia `avenmail.mail.read`.",
    auth: "user",
    successStatus: 200,
    envelope: true,
    parameters: [ACCOUNT_ID_PARAM],
    dataSchemaName: "FoldersList",
    dataSchema: FoldersList,
    responseSchemaName: "FoldersListResponse",
    responseDescription: "Lista folderów skrzynki.",
    errors: {
      401: ["UNAUTHENTICATED"],
      403: ["PRODUCT_ACCESS_REQUIRED", "PERMISSION_DENIED"],
      404: ["NOT_FOUND"],
      422: ["MAIL_AUTH_FAILED", "MAIL_HOST_NOT_ALLOWED"],
      500: ["INTERNAL_ERROR"],
      502: ["MAIL_CONNECTION_FAILED"],
      503: ["INTERNAL_ERROR"],
      504: ["MAIL_TIMEOUT"],
    },
  },
  createFolder: {
    method: "POST",
    path: `${API_PREFIX}/accounts/{id}/folders`,
    operationId: "createFolder",
    tag: "Mail",
    summary: "Nowy folder w skrzynce",
    description:
      "Zakłada folder na serwerze poczty, na najwyższym poziomie albo w innym folderze. Nazwa, która już jest w tym miejscu, daje `409 CONFLICT`. Wymaga uprawnienia `avenmail.mail.read`.",
    auth: "user",
    successStatus: 201,
    envelope: true,
    parameters: [ACCOUNT_ID_PARAM],
    requestBodySchemaName: "CreateFolderRequest",
    requestBodySchema: CreateFolderRequest,
    requestBodyRequired: true,
    requestBodyDescription: "Nazwa i folder nadrzędny.",
    dataSchemaName: "FolderRef",
    dataSchema: FolderRef,
    responseSchemaName: "FolderRefResponse",
    responseDescription: "Ścieżka nowego folderu.",
    errors: {
      401: ["UNAUTHENTICATED"],
      403: ["PRODUCT_ACCESS_REQUIRED", "PERMISSION_DENIED"],
      404: ["NOT_FOUND"],
      409: ["CONFLICT"],
      422: ["VALIDATION_FAILED", "MAIL_REJECTED", "MAIL_AUTH_FAILED", "MAIL_HOST_NOT_ALLOWED"],
      500: ["INTERNAL_ERROR"],
      502: ["MAIL_CONNECTION_FAILED"],
      503: ["INTERNAL_ERROR"],
      504: ["MAIL_TIMEOUT"],
    },
  },
  updateFolder: {
    method: "PATCH",
    path: `${API_PREFIX}/accounts/{id}/folders`,
    operationId: "updateFolder",
    tag: "Mail",
    summary: "Zmiana nazwy albo miejsca folderu",
    description:
      "Zmienia nazwę folderu osoby albo przenosi go do innego folderu, razem z podfolderami i wiadomościami. Folderów systemowych, np. Odebranych albo Kosza, nie da się zmienić. Wymaga uprawnienia `avenmail.mail.read`.",
    auth: "user",
    successStatus: 200,
    envelope: true,
    parameters: [ACCOUNT_ID_PARAM],
    requestBodySchemaName: "UpdateFolderRequest",
    requestBodySchema: UpdateFolderRequest,
    requestBodyRequired: true,
    requestBodyDescription: "Ścieżka folderu, nazwa i opcjonalnie nowy folder nadrzędny.",
    dataSchemaName: "FolderRef",
    dataSchema: FolderRef,
    responseSchemaName: "FolderRefResponse",
    responseDescription: "Nowa ścieżka folderu.",
    errors: {
      401: ["UNAUTHENTICATED"],
      403: ["PRODUCT_ACCESS_REQUIRED", "PERMISSION_DENIED"],
      404: ["NOT_FOUND"],
      409: ["CONFLICT"],
      422: ["VALIDATION_FAILED", "MAIL_REJECTED", "MAIL_AUTH_FAILED", "MAIL_HOST_NOT_ALLOWED"],
      500: ["INTERNAL_ERROR"],
      502: ["MAIL_CONNECTION_FAILED"],
      503: ["INTERNAL_ERROR"],
      504: ["MAIL_TIMEOUT"],
    },
  },
  deleteFolder: {
    method: "DELETE",
    path: `${API_PREFIX}/accounts/{id}/folders`,
    operationId: "deleteFolder",
    tag: "Mail",
    summary: "Usunięcie folderu z podfolderami",
    description:
      "Usuwa folder osoby razem z podfolderami. Wiadomości trafiają do Kosza, a z folderu w Koszu albo ze skrzynki bez Kosza znikają na stałe. W Gmailu znikają tylko etykiety, a wiadomości zostają. Folderów systemowych nie da się usunąć. Wymaga uprawnienia `avenmail.mail.read`.",
    auth: "user",
    successStatus: 200,
    envelope: true,
    parameters: [ACCOUNT_ID_PARAM, REQUIRED_FOLDER_QUERY_PARAM],
    dataSchemaName: "EmptyResult",
    dataSchema: EmptyResult,
    responseSchemaName: "EmptyResponse",
    responseDescription: "Folder został usunięty.",
    errors: {
      401: ["UNAUTHENTICATED"],
      403: ["PRODUCT_ACCESS_REQUIRED", "PERMISSION_DENIED"],
      404: ["NOT_FOUND"],
      422: ["VALIDATION_FAILED", "MAIL_REJECTED", "MAIL_AUTH_FAILED", "MAIL_HOST_NOT_ALLOWED"],
      500: ["INTERNAL_ERROR"],
      502: ["MAIL_CONNECTION_FAILED"],
      503: ["INTERNAL_ERROR"],
      504: ["MAIL_TIMEOUT"],
    },
  },
  changeFolderMessages: {
    method: "POST",
    path: `${API_PREFIX}/accounts/{id}/folders/messages`,
    operationId: "changeFolderMessages",
    tag: "Mail",
    summary: "Jedno działanie na wszystkich wiadomościach folderu",
    description:
      "Oznacza wszystkie wiadomości folderu jako przeczytane (`read`) albo usuwa je na stałe (`empty`, tylko w Koszu i Spamie). Wymaga uprawnienia `avenmail.mail.read`.",
    auth: "user",
    successStatus: 200,
    envelope: true,
    parameters: [ACCOUNT_ID_PARAM],
    requestBodySchemaName: "FolderMessagesRequest",
    requestBodySchema: FolderMessagesRequest,
    requestBodyRequired: true,
    requestBodyDescription: "Folder i działanie.",
    dataSchemaName: "EmptyResult",
    dataSchema: EmptyResult,
    responseSchemaName: "EmptyResponse",
    responseDescription: "Działanie zostało wykonane.",
    errors: {
      401: ["UNAUTHENTICATED"],
      403: ["PRODUCT_ACCESS_REQUIRED", "PERMISSION_DENIED"],
      404: ["NOT_FOUND"],
      422: ["VALIDATION_FAILED", "MAIL_REJECTED", "MAIL_AUTH_FAILED", "MAIL_HOST_NOT_ALLOWED"],
      500: ["INTERNAL_ERROR"],
      502: ["MAIL_CONNECTION_FAILED"],
      503: ["INTERNAL_ERROR"],
      504: ["MAIL_TIMEOUT"],
    },
  },
  listMessages: {
    method: "GET",
    path: `${API_PREFIX}/accounts/{id}/messages`,
    operationId: "listMessages",
    tag: "Mail",
    summary: "Strona wiadomości w folderze",
    description:
      "Pobiera stronę nagłówków i podglądów wiadomości z folderu IMAP od najnowszych. Wymaga uprawnienia `avenmail.mail.read`.",
    auth: "user",
    successStatus: 200,
    envelope: true,
    parameters: [
      ACCOUNT_ID_PARAM,
      {
        name: "folder",
        in: "query",
        required: false,
        description: "Ścieżka folderu IMAP (domyślnie `INBOX`).",
        schema: FolderPathSchema,
      },
      {
        name: "page",
        in: "query",
        required: false,
        description: "Numer strony (od 1, domyślnie 1).",
        schema: PageNumberSchema,
      },
      {
        name: "pageSize",
        in: "query",
        required: false,
        description: "Liczba wiadomości na stronie (1-100, domyślnie 50).",
        schema: PageSizeSchema,
      },
    ],
    dataSchemaName: "MessagePage",
    dataSchema: MessagePage,
    responseSchemaName: "MessagePageResponse",
    responseDescription: "Strona wiadomości w folderze.",
    errors: {
      401: ["UNAUTHENTICATED"],
      403: ["PRODUCT_ACCESS_REQUIRED", "PERMISSION_DENIED"],
      404: ["NOT_FOUND"],
      422: ["VALIDATION_FAILED", "MAIL_AUTH_FAILED", "MAIL_HOST_NOT_ALLOWED"],
      500: ["INTERNAL_ERROR"],
      502: ["MAIL_CONNECTION_FAILED"],
      503: ["INTERNAL_ERROR"],
      504: ["MAIL_TIMEOUT"],
    },
  },
  searchMessages: {
    method: "POST",
    path: `${API_PREFIX}/accounts/{id}/messages/search`,
    operationId: "searchMessages",
    tag: "Mail",
    summary: "Wyszukiwanie wiadomości w folderze",
    description:
      "Wyszukuje wiadomości w podanym folderze przez IMAP SEARCH bez zapisywania i indeksowania treści. " +
      "Metoda POST jest celowa: szukana fraza jest prywatna i nie może trafiać do adresu URL ani logów dostępu. " +
      "Wymaga uprawnienia `avenmail.mail.read`.",
    auth: "user",
    successStatus: 200,
    envelope: true,
    parameters: [ACCOUNT_ID_PARAM],
    requestBodySchemaName: "SearchRequest",
    requestBodySchema: SearchRequest,
    requestBodyRequired: true,
    requestBodyDescription: "Folder, szukany tekst i stronicowanie.",
    dataSchemaName: "MessagePage",
    dataSchema: MessagePage,
    responseSchemaName: "MessagePageResponse",
    responseDescription: "Strona pasujących wiadomości w folderze.",
    errors: {
      401: ["UNAUTHENTICATED"],
      403: ["PRODUCT_ACCESS_REQUIRED", "PERMISSION_DENIED"],
      404: ["NOT_FOUND"],
      422: ["VALIDATION_FAILED", "MAIL_AUTH_FAILED", "MAIL_HOST_NOT_ALLOWED", "MAIL_REJECTED"],
      429: ["RATE_LIMITED"],
      500: ["INTERNAL_ERROR"],
      502: ["MAIL_CONNECTION_FAILED"],
      503: ["INTERNAL_ERROR"],
      504: ["MAIL_TIMEOUT"],
    },
  },
  listFiles: {
    method: "GET",
    path: `${API_PREFIX}/accounts/{id}/attachments`,
    operationId: "listFiles",
    tag: "Mail",
    summary: "Spis plików ze skrzynki",
    description:
      "Zwraca opisy plików (nazwa, typ, przybliżony rozmiar) z wiadomości z załącznikami, od najnowszych, w jednym " +
      "połączeniu IMAP i bez pobierania zawartości. Bez `folder` przegląda razem Odebrane, Wysłane i Archiwum. " +
      "Strona liczy wiadomości, a nie pliki. Niczego nie zapisuje. Wymaga uprawnienia `avenmail.mail.read`.",
    auth: "user",
    successStatus: 200,
    envelope: true,
    parameters: [
      ACCOUNT_ID_PARAM,
      {
        name: "folder",
        in: "query",
        required: false,
        description: "Ścieżka jednego folderu IMAP (domyślnie Odebrane, Wysłane i Archiwum razem).",
        schema: FolderPathSchema,
      },
      {
        name: "since",
        in: "query",
        required: false,
        description: "Tylko wiadomości przyjęte od tego dnia, np. `2026-01-01`.",
        schema: z.iso.date(),
      },
      {
        name: "page",
        in: "query",
        required: false,
        description: "Numer strony (od 1, domyślnie 1).",
        schema: PageNumberSchema,
      },
      {
        name: "pageSize",
        in: "query",
        required: false,
        description: "Liczba wiadomości na stronie (1-100, domyślnie 100).",
        schema: PageSizeSchema,
      },
    ],
    dataSchemaName: "FilesPage",
    dataSchema: FilesPage,
    responseSchemaName: "FilesPageResponse",
    responseDescription: "Strona spisu plików.",
    errors: {
      401: ["UNAUTHENTICATED"],
      403: ["PRODUCT_ACCESS_REQUIRED", "PERMISSION_DENIED"],
      404: ["NOT_FOUND"],
      422: ["VALIDATION_FAILED", "MAIL_AUTH_FAILED", "MAIL_HOST_NOT_ALLOWED", "MAIL_REJECTED"],
      429: ["RATE_LIMITED"],
      500: ["INTERNAL_ERROR"],
      502: ["MAIL_CONNECTION_FAILED"],
      503: ["INTERNAL_ERROR"],
      504: ["MAIL_TIMEOUT"],
    },
  },
  listNewsletters: {
    method: "GET",
    path: `${API_PREFIX}/accounts/{id}/newsletters`,
    operationId: "listNewsletters",
    tag: "Mail",
    summary: "Nadawcy newsletterów",
    description:
      "Zwraca nadawców, z których listy da się wypisać (nagłówek `List-Unsubscribe`), od tego, który napisał ostatnio: " +
      "temat i data najnowszej wiadomości, sposoby wypisania się z niej i numery wszystkich jego newsletterów. Czyta same " +
      "nagłówki najwyżej 3000 ostatnich newsletterów w folderze i niczego nie zapisuje. Folder ze spamem zawsze jest " +
      "pusty, tak samo jak lista bez wiadomości, w których serwer poczty wykrył podszywanie się. Wymaga uprawnienia " +
      "`avenmail.mail.read`.",
    auth: "user",
    successStatus: 200,
    envelope: true,
    parameters: [
      ACCOUNT_ID_PARAM,
      {
        name: "folder",
        in: "query",
        required: false,
        description: "Ścieżka folderu IMAP (domyślnie `INBOX`).",
        schema: FolderPathSchema,
      },
      {
        name: "since",
        in: "query",
        required: false,
        description: "Tylko wiadomości przyjęte od tego dnia, np. `2026-01-01`.",
        schema: z.iso.date(),
      },
    ],
    dataSchemaName: "NewsletterList",
    dataSchema: NewsletterList,
    responseSchemaName: "NewsletterListResponse",
    responseDescription: "Nadawcy newsletterów.",
    errors: {
      401: ["UNAUTHENTICATED"],
      403: ["PRODUCT_ACCESS_REQUIRED", "PERMISSION_DENIED"],
      404: ["NOT_FOUND"],
      422: ["VALIDATION_FAILED", "MAIL_AUTH_FAILED", "MAIL_HOST_NOT_ALLOWED", "MAIL_REJECTED"],
      429: ["RATE_LIMITED"],
      500: ["INTERNAL_ERROR"],
      502: ["MAIL_CONNECTION_FAILED"],
      503: ["INTERNAL_ERROR"],
      504: ["MAIL_TIMEOUT"],
    },
  },
  changeMessages: {
    method: "POST",
    path: `${API_PREFIX}/accounts/{id}/messages/batch`,
    operationId: "changeMessages",
    tag: "Mail",
    summary: "Jedno działanie na wielu wiadomościach",
    description:
      "Oznacza, przenosi, archiwizuje albo usuwa do 200 wiadomości z jednego folderu w jednym połączeniu z serwerem poczty. Usunięcie przenosi do kosza, a z kosza (albo bez folderu kosza) usuwa na stałe. Zwraca nowe numery przeniesionych wiadomości, jeśli podał je serwer poczty. Wymaga uprawnienia `avenmail.mail.read`.",
    auth: "user",
    successStatus: 200,
    envelope: true,
    parameters: [ACCOUNT_ID_PARAM],
    requestBodySchemaName: "BatchRequest",
    requestBodySchema: BatchRequest,
    requestBodyRequired: true,
    requestBodyDescription: "Folder, numery wiadomości i działanie.",
    dataSchemaName: "BatchResult",
    dataSchema: BatchResult,
    responseSchemaName: "BatchResponse",
    responseDescription: "Działanie zostało wykonane.",
    errors: {
      401: ["UNAUTHENTICATED"],
      403: ["PRODUCT_ACCESS_REQUIRED", "PERMISSION_DENIED"],
      404: ["NOT_FOUND"],
      422: ["VALIDATION_FAILED", "MAIL_AUTH_FAILED", "MAIL_HOST_NOT_ALLOWED"],
      500: ["INTERNAL_ERROR"],
      502: ["MAIL_CONNECTION_FAILED"],
      503: ["INTERNAL_ERROR"],
      504: ["MAIL_TIMEOUT"],
    },
  },
  getMessage: {
    method: "GET",
    path: `${API_PREFIX}/accounts/{id}/messages/{uid}`,
    operationId: "getMessage",
    tag: "Mail",
    summary: "Pełna treść pojedynczej wiadomości",
    description:
      "Pobiera pełną wiadomość na żądanie z IMAP bez zapisywania jej treści na serwerze. Wymaga uprawnienia `avenmail.mail.read`.",
    auth: "user",
    successStatus: 200,
    envelope: true,
    parameters: [ACCOUNT_ID_PARAM, MESSAGE_UID_PARAM, REQUIRED_FOLDER_QUERY_PARAM],
    dataSchemaName: "Message",
    dataSchema: Message,
    responseSchemaName: "MessageResponse",
    responseDescription: "Szczegóły wiadomości.",
    errors: {
      401: ["UNAUTHENTICATED"],
      403: ["PRODUCT_ACCESS_REQUIRED", "PERMISSION_DENIED"],
      404: ["NOT_FOUND"],
      422: ["VALIDATION_FAILED", "MAIL_AUTH_FAILED", "MAIL_HOST_NOT_ALLOWED"],
      500: ["INTERNAL_ERROR"],
      502: ["MAIL_CONNECTION_FAILED"],
      503: ["INTERNAL_ERROR"],
      504: ["MAIL_TIMEOUT"],
    },
  },
  getMessageDetails: {
    method: "GET",
    path: `${API_PREFIX}/accounts/{id}/messages/{uid}/details`,
    operationId: "getMessageDetails",
    tag: "Mail",
    summary: "Szczegóły nagłówków i sprawdzenie nadawcy",
    description:
      "Pobiera wyłącznie nagłówki wiadomości z IMAP (bez treści i bez zmiany flag) oraz wynik parsowania najwyższego " +
      "nagłówka `Authentication-Results`. Wymaga uprawnienia `avenmail.mail.read`.",
    auth: "user",
    successStatus: 200,
    envelope: true,
    parameters: [ACCOUNT_ID_PARAM, MESSAGE_UID_PARAM, REQUIRED_FOLDER_QUERY_PARAM],
    dataSchemaName: "MessageDetails",
    dataSchema: MessageDetails,
    responseSchemaName: "MessageDetailsResponse",
    responseDescription: "Nagłówki i wynik sprawdzenia nadawcy wiadomości.",
    errors: {
      401: ["UNAUTHENTICATED"],
      403: ["PRODUCT_ACCESS_REQUIRED", "PERMISSION_DENIED"],
      404: ["NOT_FOUND"],
      422: ["VALIDATION_FAILED", "MAIL_AUTH_FAILED", "MAIL_HOST_NOT_ALLOWED"],
      500: ["INTERNAL_ERROR"],
      502: ["MAIL_CONNECTION_FAILED"],
      503: ["INTERNAL_ERROR"],
      504: ["MAIL_TIMEOUT"],
    },
  },
  getMessageThread: {
    method: "GET",
    path: `${API_PREFIX}/accounts/{id}/messages/{uid}/thread`,
    operationId: "getMessageThread",
    tag: "Mail",
    summary: "Wiadomości tej samej rozmowy",
    description:
      "Wyszukuje w skrzynce IMAP wiadomości powiązane identyfikatorami `Message-ID`, `In-Reply-To` i `References` " +
      "(w otwartym folderze, Odebranych, Wysłanych i Archiwum albo Całej poczcie), bez zapisywania w bazie. " +
      "Zwraca najwyżej 100 wiadomości od najstarszej do najnowszej. Wymaga uprawnienia `avenmail.mail.read`.",
    auth: "user",
    successStatus: 200,
    envelope: true,
    parameters: [ACCOUNT_ID_PARAM, MESSAGE_UID_PARAM, REQUIRED_FOLDER_QUERY_PARAM],
    dataSchemaName: "ThreadMessagesList",
    dataSchema: ThreadMessagesList,
    responseSchemaName: "ThreadMessagesListResponse",
    responseDescription: "Lista wiadomości tej samej rozmowy od najstarszej do najnowszej.",
    errors: {
      401: ["UNAUTHENTICATED"],
      403: ["PRODUCT_ACCESS_REQUIRED", "PERMISSION_DENIED"],
      404: ["NOT_FOUND"],
      422: ["VALIDATION_FAILED", "MAIL_AUTH_FAILED", "MAIL_HOST_NOT_ALLOWED"],
      500: ["INTERNAL_ERROR"],
      502: ["MAIL_CONNECTION_FAILED"],
      503: ["INTERNAL_ERROR"],
      504: ["MAIL_TIMEOUT"],
    },
  },
  getMessageSource: {
    method: "GET",
    path: `${API_PREFIX}/accounts/{id}/messages/{uid}/source`,
    operationId: "getMessageSource",
    tag: "Mail",
    summary: "Pobranie surowego źródła wiadomości (.eml)",
    description:
      "Pobiera surowe źródło wiadomości na żądanie z IMAP bez zapisywania go na serwerze (limit jak dla załączników, 25 MB). " +
      "Odpowiedź zawsze ma `Content-Type: application/octet-stream`, `Content-Disposition: attachment` i " +
      "`Cache-Control: private, no-store`. Wymaga uprawnienia `avenmail.mail.read`.",
    auth: "user",
    successStatus: 200,
    envelope: false,
    parameters: [ACCOUNT_ID_PARAM, MESSAGE_UID_PARAM, REQUIRED_FOLDER_QUERY_PARAM],
    fileResponse: true,
    responseDescription: "Surowe źródło wiadomości.",
    errors: {
      401: ["UNAUTHENTICATED"],
      403: ["PRODUCT_ACCESS_REQUIRED", "PERMISSION_DENIED"],
      404: ["NOT_FOUND"],
      413: ["PAYLOAD_TOO_LARGE"],
      422: ["VALIDATION_FAILED", "MAIL_AUTH_FAILED", "MAIL_HOST_NOT_ALLOWED"],
      500: ["INTERNAL_ERROR"],
      502: ["MAIL_CONNECTION_FAILED"],
      503: ["INTERNAL_ERROR"],
      504: ["MAIL_TIMEOUT"],
    },
  },
  updateMessageFlags: {
    method: "PATCH",
    path: `${API_PREFIX}/accounts/{id}/messages/{uid}`,
    operationId: "updateMessageFlags",
    tag: "Mail",
    summary: "Zmiana flag wiadomości (przeczytana, gwiazdka)",
    description:
      "Aktualizuje flagi `seen` i `flagged` wiadomości w folderze IMAP. Wymaga uprawnienia `avenmail.mail.read`.",
    auth: "user",
    successStatus: 200,
    envelope: true,
    parameters: [ACCOUNT_ID_PARAM, MESSAGE_UID_PARAM, REQUIRED_FOLDER_QUERY_PARAM],
    requestBodySchemaName: "FlagsRequest",
    requestBodySchema: FlagsRequest,
    requestBodyRequired: true,
    requestBodyDescription: "Flagi do ustawienia (co najmniej jedno z pól `seen` lub `flagged`).",
    dataSchemaName: "EmptyResult",
    dataSchema: EmptyResult,
    responseSchemaName: "EmptyResponse",
    responseDescription: "Flagi wiadomości zostały zaktualizowane.",
    errors: {
      401: ["UNAUTHENTICATED"],
      403: ["PRODUCT_ACCESS_REQUIRED", "PERMISSION_DENIED"],
      404: ["NOT_FOUND"],
      422: ["VALIDATION_FAILED", "MAIL_AUTH_FAILED", "MAIL_HOST_NOT_ALLOWED"],
      500: ["INTERNAL_ERROR"],
      502: ["MAIL_CONNECTION_FAILED"],
      503: ["INTERNAL_ERROR"],
      504: ["MAIL_TIMEOUT"],
    },
  },
  deleteMessage: {
    method: "DELETE",
    path: `${API_PREFIX}/accounts/{id}/messages/{uid}`,
    operationId: "deleteMessage",
    tag: "Mail",
    summary: "Usunięcie wiadomości (do kosza albo na stałe)",
    description:
      "Przenosi wiadomość do kosza, a z kosza (albo bez folderu kosza) usuwa ją na stałe. Wymaga uprawnienia `avenmail.mail.read`.",
    auth: "user",
    successStatus: 200,
    envelope: true,
    parameters: [ACCOUNT_ID_PARAM, MESSAGE_UID_PARAM, REQUIRED_FOLDER_QUERY_PARAM],
    dataSchemaName: "DeleteMessageResult",
    dataSchema: DeleteMessageResult,
    responseSchemaName: "DeleteMessageResponse",
    responseDescription: "Wynik usunięcia wiadomości.",
    errors: {
      401: ["UNAUTHENTICATED"],
      403: ["PRODUCT_ACCESS_REQUIRED", "PERMISSION_DENIED"],
      404: ["NOT_FOUND"],
      422: ["VALIDATION_FAILED", "MAIL_AUTH_FAILED", "MAIL_HOST_NOT_ALLOWED"],
      500: ["INTERNAL_ERROR"],
      502: ["MAIL_CONNECTION_FAILED"],
      503: ["INTERNAL_ERROR"],
      504: ["MAIL_TIMEOUT"],
    },
  },
  moveMessage: {
    method: "POST",
    path: `${API_PREFIX}/accounts/{id}/messages/{uid}/move`,
    operationId: "moveMessage",
    tag: "Mail",
    summary: "Przeniesienie wiadomości do innego folderu",
    description: "Przenosi wskazaną wiadomość do docelowego folderu IMAP. Wymaga uprawnienia `avenmail.mail.read`.",
    auth: "user",
    successStatus: 200,
    envelope: true,
    parameters: [ACCOUNT_ID_PARAM, MESSAGE_UID_PARAM, REQUIRED_FOLDER_QUERY_PARAM],
    requestBodySchemaName: "MoveRequest",
    requestBodySchema: MoveRequest,
    requestBodyRequired: true,
    requestBodyDescription: "Docelowa ścieżka folderu IMAP.",
    dataSchemaName: "EmptyResult",
    dataSchema: EmptyResult,
    responseSchemaName: "EmptyResponse",
    responseDescription: "Wiadomość została przeniesiona.",
    errors: {
      401: ["UNAUTHENTICATED"],
      403: ["PRODUCT_ACCESS_REQUIRED", "PERMISSION_DENIED"],
      404: ["NOT_FOUND"],
      422: ["VALIDATION_FAILED", "MAIL_AUTH_FAILED", "MAIL_HOST_NOT_ALLOWED"],
      500: ["INTERNAL_ERROR"],
      502: ["MAIL_CONNECTION_FAILED"],
      503: ["INTERNAL_ERROR"],
      504: ["MAIL_TIMEOUT"],
    },
  },
  unsubscribeMessage: {
    method: "POST",
    path: `${API_PREFIX}/accounts/{id}/messages/{uid}/unsubscribe`,
    operationId: "unsubscribeMessage",
    tag: "Mail",
    summary: "Wypisanie z listy mailingowej",
    description:
      "Wysyła prośbę o wypisanie (RFC 8058) na adres z nagłówka `List-Unsubscribe` tej wiadomości; adresu nie da się podać " +
      "w żądaniu. Działa tylko dla wiadomości, która w polu `unsubscribe` ma sposób `request`. Kod `UNSUBSCRIBE_FAILED` " +
      "oznacza, że serwer nadawcy nie przyjął prośby. Wymaga uprawnienia `avenmail.mail.read`.",
    auth: "user",
    successStatus: 200,
    envelope: true,
    parameters: [ACCOUNT_ID_PARAM, MESSAGE_UID_PARAM, REQUIRED_FOLDER_QUERY_PARAM],
    dataSchemaName: "EmptyResult",
    dataSchema: EmptyResult,
    responseSchemaName: "EmptyResponse",
    responseDescription: "Serwer nadawcy przyjął prośbę.",
    errors: {
      401: ["UNAUTHENTICATED"],
      403: ["PRODUCT_ACCESS_REQUIRED", "PERMISSION_DENIED"],
      404: ["NOT_FOUND"],
      422: ["VALIDATION_FAILED", "MAIL_AUTH_FAILED", "MAIL_HOST_NOT_ALLOWED"],
      429: ["RATE_LIMITED"],
      500: ["INTERNAL_ERROR"],
      502: ["MAIL_CONNECTION_FAILED", "UNSUBSCRIBE_FAILED"],
      503: ["INTERNAL_ERROR"],
      504: ["MAIL_TIMEOUT"],
    },
  },
  answerInvitation: {
    method: "POST",
    path: `${API_PREFIX}/accounts/{id}/messages/{uid}/invitation`,
    operationId: "answerInvitation",
    tag: "Mail",
    summary: "Odpowiedź na zaproszenie na spotkanie",
    description:
      "Wysyła odpowiedź na zaproszenie (iMIP `REPLY`, RFC 6047 i RFC 5546) wyłącznie do organizatora odczytanego z pliku " +
      "kalendarza wiadomości i oznacza wiadomość słowem kluczowym `$Aven*`. Żadne dane spotkania nie pochodzą z żądania. " +
      "Dopisuje kopię do folderu Wysłane, gdy serwer nie robi tego sam. Wymaga uprawnień `avenmail.mail.read` i " +
      "`avenmail.mail.send`.",
    auth: "user",
    successStatus: 200,
    envelope: true,
    parameters: [ACCOUNT_ID_PARAM, MESSAGE_UID_PARAM, REQUIRED_FOLDER_QUERY_PARAM],
    requestBodySchemaName: "InvitationAnswerRequest",
    requestBodySchema: InvitationAnswerRequest,
    requestBodyRequired: true,
    requestBodyDescription: "Wybrana odpowiedź: `accepted`, `tentative` albo `declined`.",
    dataSchemaName: "InvitationAnswerResult",
    dataSchema: InvitationAnswerResult,
    responseSchemaName: "InvitationAnswerResponse",
    responseDescription: "Odpowiedź została wysłana.",
    errors: {
      401: ["UNAUTHENTICATED"],
      403: ["PRODUCT_ACCESS_REQUIRED", "PERMISSION_DENIED"],
      404: ["NOT_FOUND"],
      422: ["VALIDATION_FAILED", "MAIL_AUTH_FAILED", "MAIL_HOST_NOT_ALLOWED", "MAIL_REJECTED"],
      429: ["RATE_LIMITED"],
      500: ["INTERNAL_ERROR"],
      502: ["MAIL_CONNECTION_FAILED"],
      503: ["INTERNAL_ERROR"],
      504: ["MAIL_TIMEOUT"],
    },
  },
  getAttachment: {
    method: "GET",
    path: `${API_PREFIX}/accounts/{id}/messages/{uid}/attachments/{attachmentId}`,
    operationId: "getAttachment",
    tag: "Mail",
    summary: "Pobranie załącznika",
    description:
      "Pobiera plik z wiadomości na żądanie z IMAP bez zapisywania go na serwerze. Odpowiedź zawsze ma `Content-Disposition: attachment`. Wymaga uprawnienia `avenmail.mail.read`.",
    auth: "user",
    successStatus: 200,
    envelope: false,
    parameters: [
      ACCOUNT_ID_PARAM,
      MESSAGE_UID_PARAM,
      {
        name: "attachmentId",
        in: "path",
        required: true,
        description: "Numer załącznika z pola `attachments[].id` wiadomości.",
        schema: AttachmentId,
      },
      REQUIRED_FOLDER_QUERY_PARAM,
    ],
    fileResponse: true,
    responseDescription: "Plik z wiadomości.",
    errors: {
      401: ["UNAUTHENTICATED"],
      403: ["PRODUCT_ACCESS_REQUIRED", "PERMISSION_DENIED"],
      404: ["NOT_FOUND"],
      422: ["VALIDATION_FAILED", "MAIL_AUTH_FAILED", "MAIL_HOST_NOT_ALLOWED"],
      500: ["INTERNAL_ERROR"],
      502: ["MAIL_CONNECTION_FAILED"],
      503: ["INTERNAL_ERROR"],
      504: ["MAIL_TIMEOUT"],
    },
  },
  sendMessage: {
    method: "POST",
    path: `${API_PREFIX}/accounts/{id}/send`,
    operationId: "sendMessage",
    tag: "Mail",
    summary: "Wysłanie wiadomości e-mail przez SMTP",
    description:
      "Wysyła wiadomość przez SMTP i dopisuje kopię do folderu Wysłane (gdy serwer nie robi tego sam). Nowe pliki wymagają `multipart/form-data`, a pliki z wiadomości w skrzynce wystarczy wskazać w `attachments`; razem najwyżej 25 MB. Pole `draft` usuwa zapisaną wersję roboczą po wysłaniu. Wymaga uprawnienia `avenmail.mail.send`, a przy `attachments` albo `draft` także `avenmail.mail.read`.",
    auth: "user",
    successStatus: 200,
    envelope: true,
    parameters: [ACCOUNT_ID_PARAM],
    requestBodySchemaName: "SendRequest",
    requestBodySchema: SendRequest,
    requestBodyRequired: true,
    requestBodyDescription: "Odbiorcy, temat, treść i załączniki wysyłanej wiadomości.",
    requestFormSchemaName: "SendForm",
    requestFormSchema: SendForm,
    dataSchemaName: "SendResult",
    dataSchema: SendResult,
    responseSchemaName: "SendResponse",
    responseDescription: "Wiadomość została wysłana.",
    errors: {
      401: ["UNAUTHENTICATED"],
      403: ["PRODUCT_ACCESS_REQUIRED", "PERMISSION_DENIED"],
      404: ["NOT_FOUND"],
      413: ["PAYLOAD_TOO_LARGE"],
      422: ["VALIDATION_FAILED", "MAIL_AUTH_FAILED", "MAIL_HOST_NOT_ALLOWED", "MAIL_REJECTED"],
      429: ["RATE_LIMITED"],
      500: ["INTERNAL_ERROR"],
      502: ["MAIL_CONNECTION_FAILED"],
      503: ["INTERNAL_ERROR"],
      504: ["MAIL_TIMEOUT"],
    },
  },
  saveDraft: {
    method: "POST",
    path: `${API_PREFIX}/accounts/{id}/drafts`,
    operationId: "saveDraft",
    tag: "Mail",
    summary: "Zapisanie wersji roboczej na serwerze poczty",
    description:
      "Zapisuje wiadomość w folderze wersji roboczych IMAP (tworzy `Drafts`, gdy go nie ma), nigdy w bazie AvenMail. Po zapisaniu nowej wersji usuwa poprzednią wskazaną w `replaces`, o ile ma flagę `\\Draft` i leży w folderze wersji roboczych. Nowe pliki wymagają `multipart/form-data`; razem najwyżej 25 MB. Wymaga uprawnienia `avenmail.mail.send`, a przy `attachments` albo `replaces` także `avenmail.mail.read`.",
    auth: "user",
    successStatus: 200,
    envelope: true,
    parameters: [ACCOUNT_ID_PARAM],
    requestBodySchemaName: "DraftRequest",
    requestBodySchema: DraftRequest,
    requestBodyRequired: true,
    requestBodyDescription: "Odbiorcy (opcjonalni), temat, treść, załączniki i ewentualna poprzednia wersja robocza.",
    requestFormSchemaName: "DraftForm",
    requestFormSchema: DraftForm,
    dataSchemaName: "DraftResult",
    dataSchema: DraftResult,
    responseSchemaName: "DraftResponse",
    responseDescription: "Zapisana wersja robocza z folderem, UID i listą załączników.",
    errors: {
      401: ["UNAUTHENTICATED"],
      403: ["PRODUCT_ACCESS_REQUIRED", "PERMISSION_DENIED"],
      404: ["NOT_FOUND"],
      413: ["PAYLOAD_TOO_LARGE"],
      422: ["VALIDATION_FAILED", "MAIL_AUTH_FAILED", "MAIL_HOST_NOT_ALLOWED", "MAIL_REJECTED"],
      429: ["RATE_LIMITED"],
      500: ["INTERNAL_ERROR"],
      502: ["MAIL_CONNECTION_FAILED"],
      503: ["INTERNAL_ERROR"],
      504: ["MAIL_TIMEOUT"],
    },
  },
  deleteDraft: {
    method: "DELETE",
    path: `${API_PREFIX}/accounts/{id}/drafts/{uid}`,
    operationId: "deleteDraft",
    tag: "Mail",
    summary: "Usunięcie wersji roboczej",
    description:
      "Trwale usuwa jedną wiadomość z folderu wersji roboczych, o ile ma flagę `\\Draft`. Wymaga uprawnień `avenmail.mail.send` i `avenmail.mail.read`.",
    auth: "user",
    successStatus: 200,
    envelope: true,
    parameters: [ACCOUNT_ID_PARAM, MESSAGE_UID_PARAM, REQUIRED_FOLDER_QUERY_PARAM],
    dataSchemaName: "EmptyResult",
    dataSchema: EmptyResult,
    responseSchemaName: "EmptyResponse",
    responseDescription: "Wersja robocza została usunięta.",
    errors: {
      401: ["UNAUTHENTICATED"],
      403: ["PRODUCT_ACCESS_REQUIRED", "PERMISSION_DENIED"],
      404: ["NOT_FOUND"],
      422: ["VALIDATION_FAILED", "MAIL_AUTH_FAILED", "MAIL_HOST_NOT_ALLOWED"],
      500: ["INTERNAL_ERROR"],
      502: ["MAIL_CONNECTION_FAILED"],
      503: ["INTERNAL_ERROR"],
      504: ["MAIL_TIMEOUT"],
    },
  },

  // ── Tryb wsparcia ─────────────────────────────────────────────────────────

  listSupportMailboxes: {
    method: "GET",
    path: `${API_PREFIX}/support/mailboxes`,
    operationId: "listSupportMailboxes",
    tag: "Support",
    // Tę nazwę firma widzi w swoim dzienniku
    summary: "Podłączone skrzynki firmy, bez haseł i wiadomości",
    description:
      "Ustawienia skrzynek wszystkich osób w firmie dla operatora Monorise w trybie wsparcia (ADR-0119): właściciel, " +
      "adres, login oraz serwery IMAP i SMTP. Nie zwraca haseł, folderów ani wiadomości i nie łączy się z serwerem " +
      "poczty. Wymaga uprawnienia `avenmail.mailboxes.read` i sesji trybu wsparcia; osoba z firmy dostaje " +
      "`403 PERMISSION_DENIED`.",
    auth: "session",
    successStatus: 200,
    envelope: true,
    dataSchemaName: "SupportMailboxesList",
    dataSchema: SupportMailboxesList,
    responseSchemaName: "SupportMailboxesListResponse",
    responseDescription: "Skrzynki firmy, według adresu.",
    errors: {
      401: ["UNAUTHENTICATED"],
      403: ["PRODUCT_ACCESS_REQUIRED", "PERMISSION_DENIED"],
      500: ["INTERNAL_ERROR"],
      503: ["INTERNAL_ERROR"],
    },
  },
} as const satisfies Record<string, RouteDefinition>;

export const ROUTE_LIST: readonly RouteDefinition[] = Object.values(ROUTES);

/**
 * Jedyne trasy dla operatora w trybie wsparcia (ADR-0119). Pozostałe są zamknięte, bo pokazują treść maili albo coś
 * zmieniają. Nowa trasa też jest zamknięta, dopóki jej tu nie dopiszesz; nigdy nie dopisuj folderów ani wiadomości.
 */
export const SUPPORT_ROUTES: readonly RouteDefinition[] = [ROUTES.getMe, ROUTES.listSupportMailboxes];
