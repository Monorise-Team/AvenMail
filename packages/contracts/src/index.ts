/**
 * Kontrakt API AvenMail (`https://aven.monorise.studio/api/v1`): schematy i typy wspólne dla serwera,
 * przeglądarki, komputera i telefonu. Format odpowiedzi jak w standardzie API Monorise: `{ data, meta, error }`.
 */
import { z } from "zod";

export const API_PREFIX = "/api/v1";

/** Klient OAuth aplikacji na telefon w MonoriseCore (ADR-0089). */
export const MOBILE_CLIENT_ID = "avenmail-mobile";

/** Aplikacja na telefon podaje tu siebie i swoją wersję, np. `avenmail-mobile/1.2.0` (ADR-0047). */
export const CLIENT_VERSION_HEADER = "X-Monorise-Client";

// ── Odpowiedzi i błędy ──────────────────────────────────────────────────────

export const ERROR_CODES = [
  "UNAUTHENTICATED",
  "PERMISSION_DENIED",
  "PRODUCT_ACCESS_REQUIRED",
  "NOT_FOUND",
  "VALIDATION_FAILED",
  "PAYLOAD_TOO_LARGE",
  "CONFLICT",
  "RATE_LIMITED",
  "CLIENT_VERSION_UNSUPPORTED",
  "MAIL_AUTH_FAILED",
  "MAIL_CONNECTION_FAILED",
  "MAIL_HOST_NOT_ALLOWED",
  "MAIL_TIMEOUT",
  "MAIL_REJECTED",
  "UNSUBSCRIBE_FAILED",
  "INTERNAL_ERROR",
] as const;
export const ErrorCode = z.enum(ERROR_CODES);
export type ErrorCode = (typeof ERROR_CODES)[number];

export const ApiErrorDetail = z.object({
  field: z.string().optional(),
  message: z.string(),
});
export type ApiErrorDetail = z.infer<typeof ApiErrorDetail>;

export const ApiErrorBody = z.object({
  code: ErrorCode,
  message: z.string(),
  details: z.array(ApiErrorDetail),
});
export type ApiErrorBody = z.infer<typeof ApiErrorBody>;

export const ApiMeta = z.object({
  requestId: z.string(),
});
export type ApiMeta = z.infer<typeof ApiMeta>;

/** Koperta udanej odpowiedzi API AvenMail: `{ data, meta, error: null }` (ADR-0044). */
export function apiSuccessSchema<T extends z.ZodType>(data: T) {
  return z.object({
    data,
    meta: ApiMeta,
    error: z.null(),
  });
}

/** Koperta odpowiedzi błędu API AvenMail: `{ data: null, meta, error }` (ADR-0044). */
export function apiErrorSchema<T extends z.ZodType = typeof ApiErrorBody>(error?: T) {
  return z.object({
    data: z.null(),
    meta: ApiMeta,
    error: (error ?? ApiErrorBody) as T,
  });
}

export const ApiErrorResponse = apiErrorSchema();
export type ApiErrorResponse = z.infer<typeof ApiErrorResponse>;

export interface ApiResponse<T> {
  data: T | null;
  meta: { requestId?: string; [key: string]: unknown };
  error: ApiErrorBody | null;
}

export const Health = z.object({
  status: z.literal("ok"),
  version: z.string().nullable(),
});
export type Health = z.infer<typeof Health>;

// ── Zalogowana osoba i firma (z MonoriseCore) ───────────────────────────────

export const Capabilities = z.object({
  hasProductAccess: z.boolean(),
  readMail: z.boolean(),
  sendMail: z.boolean(),
  manageMailboxes: z.boolean(),
  /** Szablony firmowe i podpis firmowy; tylko z uprawnieniem w zakresie całej firmy (ADR-0129). */
  manageTemplates: z.boolean(),
});
export type Capabilities = z.infer<typeof Capabilities>;

export const Me = z.object({
  account: z.object({
    id: z.string(),
    /** `null` w trybie wsparcia: operator Monorise nie ma konta w firmie. */
    email: z.string().nullable(),
  }),
  employee: z.object({
    id: z.string(),
    firstName: z.string(),
    lastName: z.string(),
    fullName: z.string(),
    jobTitle: z.string().nullable(),
  }),
  organization: z.object({
    id: z.string(),
    name: z.string(),
  }),
  capabilities: Capabilities,
  /** Aplikacje osoby do przełącznika (ADR-0118); w trybie wsparcia puste. */
  apps: z.object({
    products: z.array(z.string()),
    portal: z.boolean(),
  }),
  /** Tryb wsparcia (ADR-0119): do kiedy operator Monorise ogląda ustawienia skrzynek firmy; `null` u zwykłej osoby. */
  support: z.object({ expiresAt: z.string() }).nullable(),
});
export type Me = z.infer<typeof Me>;

// ── Skrzynki ────────────────────────────────────────────────────────────────

export const Security = z.enum(["ssl", "starttls", "none"]);
export type Security = z.infer<typeof Security>;

export const ServerSettings = z.object({
  host: z
    .string()
    .trim()
    .min(1)
    .max(253)
    .regex(/^[a-z0-9.-]+$/i, "Nazwa serwera może mieć tylko litery, cyfry, kropki i myślniki"),
  port: z.number().int().min(1).max(65535),
  security: Security,
});
export type ServerSettings = z.infer<typeof ServerSettings>;

const EmailAddress = z.email().max(254);

/** Sprawdza adres e-mail według tej samej reguły co konfiguracja skrzynki i wysyłka. */
export const isValidEmail = (value: string): boolean => EmailAddress.safeParse(value).success;

export const MailAccountInput = z.object({
  email: EmailAddress,
  displayName: z.string().trim().max(120).optional(),
  /** Login, gdy różni się od adresu e-mail. */
  username: z.string().trim().max(254).optional(),
  password: z.string().min(1).max(1024),
  imap: ServerSettings,
  smtp: ServerSettings,
});
export type MailAccountInput = z.infer<typeof MailAccountInput>;

/** Skrzynka bez hasła: hasło nigdy nie wraca z serwera. */
export const MailAccount = z.object({
  id: z.string(),
  email: z.string(),
  displayName: z.string().nullable(),
  /** Podpis z formatowaniem (HTML), wstawiany pod treścią nowej wiadomości. */
  signature: z.string().nullable(),
  username: z.string().nullable(),
  imap: ServerSettings,
  smtp: ServerSettings,
  createdAt: z.string(),
});
export type MailAccount = z.infer<typeof MailAccount>;

export const MAX_SIGNATURE_LENGTH = 20_000;

/** Nazwa nadawcy i podpis skrzynki. Pusty napis usuwa wartość, a pominięte pole zostaje bez zmian. */
export const MailAccountUpdate = z.object({
  displayName: z.string().trim().max(120).optional(),
  signature: z.string().trim().max(MAX_SIGNATURE_LENGTH).optional(),
});
export type MailAccountUpdate = z.infer<typeof MailAccountUpdate>;

export const MailAccountsList = z.array(MailAccount);
export type MailAccountsList = z.infer<typeof MailAccountsList>;

/** Skrzynka z firmy widziana w trybie wsparcia (ADR-0119): ustawienia bez hasła, podpisu, folderów i wiadomości. */
export const SupportMailbox = MailAccount.omit({ signature: true }).extend({
  /** Imię i nazwisko właściciela skrzynki; `null`, gdy katalog Core już go nie podaje. */
  ownerName: z.string().nullable(),
  updatedAt: z.string(),
});
export type SupportMailbox = z.infer<typeof SupportMailbox>;

export const SupportMailboxesList = z.array(SupportMailbox);
export type SupportMailboxesList = z.infer<typeof SupportMailboxesList>;

export const TestAccountResult = z.object({
  ok: z.literal(true),
});
export type TestAccountResult = z.infer<typeof TestAccountResult>;

// ── Szablony, podpis firmowy i zaufani nadawcy (ADR-0129) ───────────────────

/**
 * Pola, które AvenMail wypełnia sam. W treści (HTML) pole to `<span data-field="recipient">[imię i nazwisko odbiorcy]</span>`;
 * nazwy i wypełnianie są w `@aven/client/display`.
 */
export const TEMPLATE_FIELDS = ["recipient", "sender", "position", "company"] as const;
export type TemplateField = (typeof TEMPLATE_FIELDS)[number];

/** Najwyżej tyle szablonów ma jedna osoba i tyle samo firmowych ma firma. */
export const MAX_TEMPLATES = 100;
export const MAX_TEMPLATE_NAME = 100;
export const MAX_TEMPLATE_LENGTH = 20_000;

/** `personal` widzi tylko autor, a `company` każda osoba w firmie, która może wysyłać wiadomości. */
export const TemplateScope = z.enum(["personal", "company"]);
export type TemplateScope = z.infer<typeof TemplateScope>;

export const MailTemplate = z.object({
  id: z.string(),
  scope: TemplateScope,
  name: z.string(),
  subject: z.string(),
  /** Treść z formatowaniem (HTML). Wpisała ją inna osoba, więc aplikacja czyści ją przed pokazaniem. */
  content: z.string(),
  updatedAt: z.string(),
});
export type MailTemplate = z.infer<typeof MailTemplate>;

export const MailTemplatesList = z.array(MailTemplate);
export type MailTemplatesList = z.infer<typeof MailTemplatesList>;

const templateFields = {
  name: z
    .string()
    .trim()
    .min(1, "Wpisz nazwę szablonu")
    .max(MAX_TEMPLATE_NAME, `Nazwa może mieć najwyżej ${MAX_TEMPLATE_NAME} znaków`),
  subject: z.string().trim().max(998),
  content: z.string().trim().min(1, "Wpisz treść szablonu").max(MAX_TEMPLATE_LENGTH, "Treść szablonu jest za długa"),
};

export const CreateTemplateRequest = z.object({
  scope: TemplateScope,
  ...templateFields,
  subject: templateFields.subject.default(""),
});
export type CreateTemplateRequest = z.input<typeof CreateTemplateRequest>;

/** Pominięte pole zostaje bez zmian. Osobisty szablon nie zmienia się w firmowy ani odwrotnie. */
export const UpdateTemplateRequest = z.object(templateFields).partial();
export type UpdateTemplateRequest = z.infer<typeof UpdateTemplateRequest>;

/** Wzór podpisu całej firmy z tymi samymi polami co szablon; `null`, gdy firma go nie ma. */
export const CompanySignature = z.object({
  content: z.string().nullable(),
});
export type CompanySignature = z.infer<typeof CompanySignature>;

/** Pusty napis usuwa podpis firmowy; podpisy już zapisane w skrzynkach zostają. */
export const CompanySignatureUpdate = z.object({
  content: z.string().trim().max(MAX_SIGNATURE_LENGTH, "Podpis jest za długi"),
});
export type CompanySignatureUpdate = z.infer<typeof CompanySignatureUpdate>;

/** Najwyżej tylu zaufanych nadawców ma jedna osoba. */
export const MAX_TRUSTED_SENDERS = 500;

/** Nadawca, od którego osoba zawsze chce widzieć obrazy z internetu. */
export const TrustedSender = z.object({
  id: z.string(),
  /** Zawsze małymi literami. */
  address: z.string(),
  createdAt: z.string(),
});
export type TrustedSender = z.infer<typeof TrustedSender>;

export const TrustedSendersList = z.array(TrustedSender).max(MAX_TRUSTED_SENDERS);
export type TrustedSendersList = z.infer<typeof TrustedSendersList>;

export const TrustedSenderRequest = z.object({ address: EmailAddress });
export type TrustedSenderRequest = z.infer<typeof TrustedSenderRequest>;

// ── Foldery i wiadomości ────────────────────────────────────────────────────

export const FolderRole = z.enum(["inbox", "sent", "drafts", "trash", "junk", "archive", "flagged", "all"]);
export type FolderRole = z.infer<typeof FolderRole>;

export const Folder = z.object({
  path: z.string(),
  name: z.string(),
  role: FolderRole.nullable(),
  delimiter: z.string().nullable(),
  total: z.number().int(),
  unread: z.number().int(),
  /** Numer, który dostanie następna wiadomość w folderze; rośnie tylko wtedy, gdy coś do niego przyszło. */
  uidNext: z.number().int().optional(),
});
export type Folder = z.infer<typeof Folder>;

export const FoldersList = z.array(Folder);
export type FoldersList = z.infer<typeof FoldersList>;

const FolderPath = z.string().min(1).max(1000);

export const MAX_FOLDER_NAME = 100;
/** Znak, który na serwerze skrzynki rozdziela foldery (zwykle `/` albo `.`), odrzuca dopiero silnik poczty. */
const FolderName = z
  .string()
  .trim()
  .min(1, "Wpisz nazwę folderu")
  .max(MAX_FOLDER_NAME, `Nazwa może mieć najwyżej ${MAX_FOLDER_NAME} znaków`)
  .refine((name) => !/[\p{Cc}*%]/u.test(name), "Nazwa nie może zawierać znaków * i %");

export const CreateFolderRequest = z.object({
  name: FolderName,
  /** Folder nadrzędny; `null` to najwyższy poziom. */
  parent: FolderPath.nullable(),
});
export type CreateFolderRequest = z.infer<typeof CreateFolderRequest>;

export const UpdateFolderRequest = z.object({
  path: FolderPath,
  name: FolderName,
  /** Nowy folder nadrzędny, `null` to najwyższy poziom; bez tego pola folder zostaje na swoim miejscu. */
  parent: FolderPath.nullable().optional(),
});
export type UpdateFolderRequest = z.infer<typeof UpdateFolderRequest>;

export const FolderRef = z.object({ path: z.string() });
export type FolderRef = z.infer<typeof FolderRef>;

/** Jedno działanie na wszystkich wiadomościach folderu; `empty` działa tylko w Koszu i Spamie. */
export const FolderMessagesRequest = z.object({ folder: FolderPath, action: z.enum(["read", "empty"]) });
export type FolderMessagesRequest = z.infer<typeof FolderMessagesRequest>;

export const Address = z.object({
  name: z.string().nullable(),
  address: z.string(),
});
export type Address = z.infer<typeof Address>;

/** Najwyżej tyle podpowiedzi adresów wraca ze skrzynki. */
export const MAX_CONTACTS = 500;

export const Contact = Address;
export type Contact = Address;

export const ContactsList = z.array(Contact).max(MAX_CONTACTS);
export type ContactsList = z.infer<typeof ContactsList>;

/** Najwyżej tyle identyfikatorów z `References` wraca w podsumowaniu wiadomości. */
export const MAX_SUMMARY_REFERENCES = 30;
/** Najwyżej tyle wiadomości wraca w jednej rozmowie. */
export const MAX_THREAD_MESSAGES = 100;

export const MessageSummary = z.object({
  uid: z.number().int(),
  messageId: z.string().nullable(),
  inReplyTo: z.string().nullable(),
  references: z.array(z.string()).max(MAX_SUMMARY_REFERENCES),
  subject: z.string(),
  from: Address.nullable(),
  to: z.array(Address),
  date: z.string(),
  seen: z.boolean(),
  flagged: z.boolean(),
  answered: z.boolean(),
  draft: z.boolean(),
  hasAttachments: z.boolean(),
  preview: z.string().nullable(),
  size: z.number().int(),
});
export type MessageSummary = z.infer<typeof MessageSummary>;

export const ThreadMessage = MessageSummary.extend({
  folder: z.string(),
});
export type ThreadMessage = z.infer<typeof ThreadMessage>;

export const ThreadMessagesList = z.array(ThreadMessage).max(MAX_THREAD_MESSAGES);
export type ThreadMessagesList = z.infer<typeof ThreadMessagesList>;

export const MessagePage = z.object({
  folder: z.string(),
  messages: z.array(MessageSummary),
  total: z.number().int(),
  page: z.number().int(),
  pageSize: z.number().int(),
});
export type MessagePage = z.infer<typeof MessagePage>;

/** Razem tyle mogą mieć pliki jednej wysyłanej wiadomości; większych nie przyjmuje większość serwerów poczty. */
export const MAX_ATTACHMENTS_BYTES = 25 * 1024 * 1024;
const MAX_ATTACHMENTS = 100;

/** Treść z formatowaniem razem z obrazami wklejonymi w tekst (około 3 MB obrazów). */
export const MAX_HTML_LENGTH = 4_000_000;
/** Ta sama treść z formatowaniem; `text` zostaje dla programów, które nie pokazują HTML. */
const MessageHtml = z.string().max(MAX_HTML_LENGTH).optional();

/** Numer części wiadomości z plikiem, taki jak w IMAP: `2` albo `2.1`. */
export const AttachmentId = z
  .string()
  .max(100)
  .regex(/^\d+(\.\d+)*$/, "Niepoprawny numer załącznika");

export const Attachment = z.object({
  id: AttachmentId,
  filename: z.string().nullable(),
  contentType: z.string(),
  size: z.number().int(),
  /** Obraz, który widać w treści HTML, więc aplikacja nie pokazuje go drugi raz na liście plików. */
  inline: z.boolean(),
});
export type Attachment = z.infer<typeof Attachment>;

/** Plik ze spisu plików skrzynki. Rozmiar jest przybliżony, bo spis nie pobiera zawartości. */
export const StoredFile = Attachment.omit({ inline: true });
export type StoredFile = z.infer<typeof StoredFile>;

/** Wskazanie wiadomości w skrzynce: folder i numer UID. */
export const MessageRef = z.object({
  folder: z.string().min(1).max(1000),
  uid: z.number().int().positive(),
});
export type MessageRef = z.infer<typeof MessageRef>;

/** Załącznik wiadomości, która już jest w skrzynce. */
export const AttachmentRef = MessageRef.extend({
  id: AttachmentId,
});
export type AttachmentRef = z.infer<typeof AttachmentRef>;

/** Sposób wypisania się z listy mailingowej z nagłówka `List-Unsubscribe` (RFC 2369 i RFC 8058). */
export const UnsubscribeOption = z.discriminatedUnion("type", [
  /** Serwer AvenMail sam wysyła prośbę do tego hosta (`POST …/unsubscribe`). */
  z.object({ type: z.literal("request"), host: z.string() }),
  /** Wiadomość na adres listy, jako link `mailto:`. */
  z.object({ type: z.literal("mail"), url: z.string() }),
  /** Strona nadawcy do otwarcia w przeglądarce. */
  z.object({ type: z.literal("page"), host: z.string(), url: z.string() }),
]);
export type UnsubscribeOption = z.infer<typeof UnsubscribeOption>;

/** Odpowiedź na zaproszenie na spotkanie (iMIP, RFC 5546). */
export const INVITATION_ANSWERS = ["accepted", "tentative", "declined"] as const;
export const InvitationAnswer = z.enum(INVITATION_ANSWERS);
export type InvitationAnswer = (typeof INVITATION_ANSWERS)[number];

export const InvitationAttendee = Address.extend({
  status: InvitationAnswer.nullable(),
  self: z.boolean(),
});
export type InvitationAttendee = z.infer<typeof InvitationAttendee>;

export const InvitationRepeat = z.object({
  every: z.enum(["day", "week", "month", "year"]),
  interval: z.number().int().min(1),
});
export type InvitationRepeat = z.infer<typeof InvitationRepeat>;

/**
 * Zaproszenie na spotkanie odczytane z pliku kalendarza w wiadomości (iMIP, RFC 6047 i RFC 5546).
 * Format `start` i `end`:
 * - `2026-12-29T09:00:00.000Z`: konkretna chwila (UTC),
 * - `2026-12-29T10:00:00` (bez strefy): czas lokalny osoby czytającej (czas „pływający” lub nieznana strefa),
 * - `2026-12-29`: cały dzień. Dla spotkań całodniowych `end` to ostatni dzień spotkania (w iCalendar zapisany jest
 *   dzień następny); `null`, gdy spotkanie trwa jeden dzień albo brak końca późniejszego niż początek.
 */
export const Invitation = z.object({
  type: z.enum(["request", "cancel", "reply", "event"]),
  title: z.string(),
  start: z.string(),
  end: z.string().nullable(),
  allDay: z.boolean(),
  location: z.string().nullable(),
  repeats: InvitationRepeat.nullable(),
  link: z.string().nullable(),
  updated: z.boolean(),
  /** `self`: spotkanie założone z tej skrzynki. */
  organizer: Address.extend({ self: z.boolean() }).nullable(),
  attendees: z.array(InvitationAttendee).max(50),
  attendeeCount: z.number().int().min(0),
  answer: InvitationAnswer.nullable(),
  canAnswer: z.boolean(),
});
export type Invitation = z.infer<typeof Invitation>;

export const InvitationAnswerRequest = z.object({
  answer: InvitationAnswer,
});
export type InvitationAnswerRequest = z.infer<typeof InvitationAnswerRequest>;

export const InvitationAnswerResult = z.object({
  answer: InvitationAnswer,
  /** Czy kopia odpowiedzi trafiła do folderu Wysłane (część serwerów robi to sama). */
  savedToSent: z.boolean(),
});
export type InvitationAnswerResult = z.infer<typeof InvitationAnswerResult>;

export const AUTHENTICATION_STATUSES = [
  "pass",
  "fail",
  "softfail",
  "neutral",
  "none",
  "temperror",
  "permerror",
] as const;
export const AuthenticationStatus = z.enum(AUTHENTICATION_STATUSES);
export type AuthenticationStatus = (typeof AUTHENTICATION_STATUSES)[number];

export const AuthenticationCheck = z.object({
  result: AuthenticationStatus,
  domain: z.string().nullable(),
});
export type AuthenticationCheck = z.infer<typeof AuthenticationCheck>;

export const MessageAuthentication = z.object({
  spf: AuthenticationCheck.nullable(),
  dkim: AuthenticationCheck.nullable(),
  dmarc: AuthenticationCheck.nullable(),
  /** Serwer, który podał wynik; Microsoft nie podaje nazwy. */
  server: z.string().nullable(),
  /** Wynik podał serwer tej skrzynki. Gdy nie, nagłówek mógł wpisać sam nadawca. */
  trusted: z.boolean(),
});
export type MessageAuthentication = z.infer<typeof MessageAuthentication>;

export const Message = MessageSummary.extend({
  cc: z.array(Address),
  bcc: z.array(Address),
  replyTo: z.array(Address),
  // Pełna wiadomość zachowuje całą listę identyfikatorów, bo odpowiedź wymaga wszystkich
  references: z.array(z.string()),
  /** HTML do wyświetlenia w ramce bez skryptów; obrazy z załączników są już wstawione. */
  html: z.string().nullable(),
  text: z.string().nullable(),
  attachments: z.array(Attachment),
  /** Sposoby wypisania się, od najwygodniejszego; brak, gdy to nie lista mailingowa albo wiadomość jest w spamie. */
  unsubscribe: z.array(UnsubscribeOption).min(1).optional(),
  /** Zaproszenie na spotkanie albo jego aktualizacja, odwołanie czy odpowiedź z pliku kalendarza. */
  invitation: Invitation.optional(),
  /** Wynik sprawdzenia nadawcy; brak, gdy serwer poczty go nie podał. */
  authentication: MessageAuthentication.optional(),
});
export type Message = z.infer<typeof Message>;

/** Nagłówki i wynik sprawdzenia nadawcy wiadomości (bez treści i bez zapisu w bazie). */
export const MessageDetails = z.object({
  from: Address.nullable(),
  /** Nagłówek `Sender`, gdy różni się od adresu `From`. */
  sender: Address.nullable(),
  replyTo: z.array(Address),
  returnPath: z.string().nullable(),
  to: z.array(Address),
  cc: z.array(Address),
  date: z.string().nullable(),
  receivedAt: z.string().nullable(),
  messageId: z.string().nullable(),
  size: z.number().int(),
  authentication: MessageAuthentication.nullable(),
  mailer: z.string().nullable(),
});
export type MessageDetails = z.infer<typeof MessageDetails>;

export const PageQuery = z.object({
  folder: z.string().min(1).max(1000).default("INBOX"),
  page: z.coerce.number().int().min(1).max(100000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(50),
});
export type PageQuery = z.infer<typeof PageQuery>;

/** Spis plików skrzynki: bez `folder` z Odebranych, Wysłanych i Archiwum razem. */
export const FilesQuery = z.object({
  folder: z.string().min(1).max(1000).optional(),
  /** Tylko wiadomości od tego dnia. */
  since: z.iso.date().optional(),
  page: z.coerce.number().int().min(1).max(100000).default(1),
  /** Liczba wiadomości, a nie plików. */
  pageSize: z.coerce.number().int().min(1).max(100).default(100),
});
export type FilesQuery = z.infer<typeof FilesQuery>;

/** Wiadomość z plikami w spisie. */
export const MessageFiles = MessageRef.extend({
  subject: z.string(),
  from: Address.nullable(),
  to: z.array(Address),
  date: z.string(),
  files: z.array(StoredFile),
});
export type MessageFiles = z.infer<typeof MessageFiles>;

/** Strona spisu plików, od najnowszych. `total` to liczba przejrzanych wiadomości z załącznikami, a nie plików. */
export const FilesPage = z.object({
  messages: z.array(MessageFiles),
  total: z.number().int(),
  page: z.number().int(),
  pageSize: z.number().int(),
});
export type FilesPage = z.infer<typeof FilesPage>;

export const NewslettersQuery = z.object({
  folder: z.string().min(1).max(1000).default("INBOX"),
  /** Tylko wiadomości od tego dnia. */
  since: z.iso.date().optional(),
});
export type NewslettersQuery = z.infer<typeof NewslettersQuery>;

/** Nadawca newslettera. Temat, data i sposoby wypisania się są z jego najnowszej wiadomości, czyli `uids[0]`. */
export const Newsletter = z.object({
  from: Address,
  subject: z.string(),
  date: z.string(),
  unsubscribe: z.array(UnsubscribeOption).min(1),
  /** Wszystkie jego newslettery w tym folderze; zwykłych wiadomości, np. o zamówieniu, tu nie ma. */
  uids: z.array(z.number().int().positive()).min(1),
  unread: z.number().int().min(0),
});
export type Newsletter = z.infer<typeof Newsletter>;

export const NewsletterList = z.object({ newsletters: z.array(Newsletter) });
export type NewsletterList = z.infer<typeof NewsletterList>;

export const SearchRequest = z.object({
  folder: z.string().min(1).max(1000).default("INBOX"),
  query: z
    .string()
    .trim()
    .min(2, "Wpisz co najmniej 2 znaki")
    .max(200)
    .refine((value) => !/\p{Cc}/u.test(value), "Zapytanie nie może zawierać znaków sterujących"),
  page: z.number().int().min(1).max(100000).default(1),
  pageSize: z.number().int().min(1).max(100).default(50),
});
export type SearchRequest = z.input<typeof SearchRequest>;

export const FlagsRequest = z
  .object({ seen: z.boolean().optional(), flagged: z.boolean().optional() })
  .refine((value) => value.seen !== undefined || value.flagged !== undefined, "Podaj seen albo flagged");
export type FlagsRequest = z.infer<typeof FlagsRequest>;

export const MoveRequest = z.object({ to: z.string().min(1).max(1000) });
export type MoveRequest = z.infer<typeof MoveRequest>;

/** Najwięcej wiadomości w jednym działaniu; dłuższe zaznaczenie aplikacja dzieli na części. */
export const MAX_BATCH = 200;

const BatchAction = z.discriminatedUnion("type", [
  z.object({ type: z.literal("flags"), seen: z.boolean().optional(), flagged: z.boolean().optional() }),
  z.object({ type: z.literal("move"), to: z.string().min(1).max(1000) }),
  /** Do Archiwum; gdy skrzynka go nie ma, serwer zakłada folder `Archive`. */
  z.object({ type: z.literal("archive") }),
  /** Do Kosza, a z Kosza albo bez niego na stałe. */
  z.object({ type: z.literal("delete") }),
]);
export type BatchAction = z.infer<typeof BatchAction>;

/** Jedno działanie na wielu wiadomościach z tego samego folderu. */
export const BatchRequest = z.object({
  folder: z.string().min(1).max(1000),
  uids: z.array(z.number().int().positive()).min(1).max(MAX_BATCH),
  action: BatchAction,
});
export type BatchRequest = z.infer<typeof BatchRequest>;

export const BatchResult = z.object({
  /** Folder docelowy i nowe numery wiadomości w nim, potrzebne do „Cofnij”; puste, gdy serwer poczty ich nie podał. */
  moved: z.object({ folder: z.string(), uids: z.array(z.number().int()) }).nullable(),
  permanently: z.boolean(),
});
export type BatchResult = z.infer<typeof BatchResult>;

export const DeleteMessageResult = z.object({
  permanently: z.boolean(),
});
export type DeleteMessageResult = z.infer<typeof DeleteMessageResult>;

export const EmptyResult = z.null();
export type EmptyResult = z.infer<typeof EmptyResult>;

export const SendRequest = z.object({
  to: z.array(Address).min(1).max(100),
  cc: z.array(Address).max(100).default([]),
  bcc: z.array(Address).max(100).default([]),
  subject: z.string().max(998).default(""),
  text: z.string().max(1_000_000),
  html: MessageHtml,
  inReplyTo: z.string().max(998).optional(),
  references: z.array(z.string().max(998)).max(100).optional(),
  /** Załączniki z innych wiadomości skrzynki, np. przy przekazaniu dalej; serwer bierze je sam. */
  attachments: z.array(AttachmentRef).max(MAX_ATTACHMENTS).default([]),
  /** Zapisana wersja robocza, z której powstała ta wiadomość; serwer usunie ją po wysłaniu. */
  draft: MessageRef.optional(),
});
export type SendRequest = z.input<typeof SendRequest>;

/** Wiadomość z nowymi plikami jako `multipart/form-data`: JSON z `SendRequest` i pliki. */
export const SendForm = z.object({
  message: SendRequest,
  files: z.array(z.file()).max(MAX_ATTACHMENTS),
});

export const SendResult = z.object({
  messageId: z.string(),
  /** Czy kopia trafiła do folderu Wysłane (część serwerów robi to sama). */
  savedToSent: z.boolean(),
});
export type SendResult = z.infer<typeof SendResult>;

export const DraftRequest = z.object({
  to: z.array(Address).max(100).default([]),
  cc: z.array(Address).max(100).default([]),
  bcc: z.array(Address).max(100).default([]),
  subject: z.string().max(998).default(""),
  text: z.string().max(1_000_000).default(""),
  html: MessageHtml,
  inReplyTo: z.string().max(998).optional(),
  references: z.array(z.string().max(998)).max(100).optional(),
  attachments: z.array(AttachmentRef).max(MAX_ATTACHMENTS).default([]),
  /** Poprzednia zapisana wersja tej samej wiadomości, do usunięcia po zapisaniu nowej. */
  replaces: MessageRef.optional(),
});
export type DraftRequest = z.input<typeof DraftRequest>;

/** Wersja robocza z nowymi plikami jako `multipart/form-data`: JSON z `DraftRequest` i pliki. */
export const DraftForm = z.object({
  message: DraftRequest,
  files: z.array(z.file()).max(MAX_ATTACHMENTS),
});

export const DraftResult = MessageRef.extend({
  attachments: z.array(Attachment),
});
export type DraftResult = z.infer<typeof DraftResult>;

export * from "./providers.js";
export * from "./permissions.js";
