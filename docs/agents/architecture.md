# Architektura AvenMail

AvenMail jest klientem poczty Monorise (ADR-0095) działającym w przeglądarce, na komputerze i na telefonie z jednym silnikiem poczty na serwerze (ADR-0088). Logowanie, firmy, dostęp do produktu, uprawnienia, kanał zdarzeń i powiadomienia e-mail pochodzą z MonoriseCore (`@monorise-team/auth`, `@monorise-team/sdk`, `@monorise-team/permissions`, `@monorise-team/events`), a baza danych działa na PostgreSQL z Prismą i RLS (ADR-0096).

## Układ przestrzeni roboczej

| Katalog                     | Rola                                                                                                                                                                                           |
| --------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `apps/web`                  | Jedna aplikacja Next.js (lokalnie port `3000`): strona produktu i API `/api/v1` na `aven.*`, poczta w przeglądarce na `aven-mail.*`.                                                           |
| `apps/desktop`              | Aplikacja na komputer: Vite, React i Tauri 2 z ekranami z `@aven/mail-ui`, logowaniem PKCE przez przeglądarkę systemową i tokenami w systemowym sejfie.                                        |
| `apps/mobile`               | Aplikacja na telefon: Expo z logowaniem, sejfem i elementami ekranów z `@monorise-team/mobile` ([`mobile.md`](mobile.md)).                                                                     |
| `packages/mail-engine`      | Silnik poczty na serwerze: IMAP (`imapflow`), SMTP (`nodemailer`), parsowanie (`mailparser`), sanityzacja i ochrona przed SSRF (`resolveMailHost`).                                            |
| `packages/contracts`        | Schematy Zod, typy odpowiedzi API (`{ data, meta, error }`, `Capabilities`, `Me`), konfiguracje dostawców, manifest uprawnień (`AVENMAIL_PERMISSIONS`) i role (`AVENMAIL_ROLE_TEMPLATES`).     |
| `packages/client`           | Typowany klient HTTP API AvenMail (ciasteczko BFF w przeglądarce, token w aplikacjach) oraz `@aven/client/display`: teksty, daty, szkice i strona wiadomości wspólne dla wszystkich aplikacji. |
| `packages/mail-ui`          | Wspólne ekrany poczty dla przeglądarki i komputera na bazie `@monorise-team/ui` i `@monorise-team/tokens`.                                                                                     |
| `packages/db`               | Baza `aven_mail` (PostgreSQL, port `5434`): schemat Prisma 7, migracje, funkcje RLS i `withUser`.                                                                                              |
| `openapi/avenmail-api.json` | Opis OpenAPI 3.1 generowany deterministycznie z katalogu ścieżek i schematów Zod.                                                                                                              |

## Routing według hosta (`apps/web/src/proxy.ts` i `src/lib/hosts.ts`)

- `aven.monorise.studio` (lokalnie `aven.localhost:3000`): wyświetla stronę produktu (`src/app/(site)/`) oraz udostępnia API `/api/v1/*`. Ścieżki `/mail` i `/mail/*` na tym hoście zwracają `404`.
- `aven-mail.monorise.studio` (lokalnie `aven-mail.localhost:3000`): przepisuje wszystkie ścieżki poza `/api/*` pod `/mail/*` (`src/app/mail/`). Lista hostów poczty może być nadpisana zmienną `AVEN_MAIL_HOSTS`.
- Żądania wstępne CORS (`OPTIONS /api/*`) przepuszczają wyłącznie pochodzenia z `AVEN_ALLOWED_ORIGINS` (domyślnie Tauri).

## Logowanie i integracja z MonoriseCore

- **Sesja przeglądarki (BFF, ADR-0098):** `apps/web/src/server/auth.ts` tworzy instancję `createWebAuth` z `@monorise-team/auth/next` dla klienta `avenmail-web` i zasobów `AVEN_API_URL` oraz `CORE_API_URL`. Sesje trafiają do `auth.sessions` (`src/server/sessions.ts`), a tokeny są szyfrowane kluczem `AVEN_SESSION_SECRET`.
- **Trasy logowania:** `/api/auth/sign-in`, `/api/auth/callback`, `/api/auth/sign-out`.
- **Tożsamość żądania:** wyłącznie `requireUser(request)` w `src/server/auth.ts`. Zwraca `Caller` (`organizationId`, `accountId`, `employeeId`, `userId`, `id`, `context`, `session`, `token`, a dla operatora Monorise `support`). AvenMail nie prowadzi własnych kont.
- **Klient Core SDK (`src/server/core.ts` i `src/server/core-machine.ts`):**
  - `createUserCoreClient(session)`: wywołania w imieniu zalogowanej osoby (`GET /core/v1/me` dla `GET /api/v1/me`).
  - `getMachineCoreClient()`: token maszynowy OAuth 2.1 (`client_credentials`, zakresy `core:permissions.read core:directory.read core:events.read core:notifications.send`), buforowany do 30 s przed wygaśnięciem z pojedynczym odświeżaniem w locie (`single-flight`). `getDataRequestsCoreClient()` ma osobny token z zakresem `core:data_requests.write` ([`data-requests.md`](data-requests.md)), a `getAuditCoreClient()` z `core:audit.write`.
  - Oba klienty ponawiają żądania przy krótkich błędach sieci i statusach `429`, `502`, `503`, `504` (`DEFAULT_CORE_RETRY`: 3 próby, 200 do 2000 ms). Przy trwałej awarii serwer odmawia bezpiecznie kodem `503` (fail-closed), z wyjątkiem wywołań best-effort takich jak powiadomienia e-mail.
- **Powiadomienia e-mail (`src/server/notifications.ts`, ADR-0048):**
  - Gdy operacja na podłączonej skrzynce w `src/server/mailboxes.ts` (`runWithConnectedMailbox` / `withConnectedMailbox`) otrzyma błąd uwierzytelnienia `MAIL_AUTH_FAILED`, serwer zleca w Core powiadomienie `POST /core/v1/organizations/{organizationId}/notifications` (`sendNotification` w `@monorise-team/sdk`) w kategorii `avenmail.alerts`.
  - Link `actionUrl` wskazuje tę skrzynkę na originie `config.appUrl` (`AVEN_MAIL_URL`), np. `${origin}/?account=<uuid>`.
  - Wywołanie działa best-effort z krótkim limitem czasu (`DEFAULT_NOTIFICATION_TIMEOUT_MS = 3000` ms), deterministycznym nagłówkiem `Idempotency-Key` (`avenmail:mailbox-auth-failed:<mailboxId>:<recipientAccountId>:<YYYY-MM-DD>`) i polityką ponawiania SDK. Błędy są logowane jako ostrzeżenie bez adresu e-mail, danych osobowych, haseł ani tokenów i nigdy nie zastępują pierwotnego błędu poczty.

## Uprawnienia, role i kanał zdarzeń

- **Deklaracja:** `packages/contracts/src/permissions.ts` (`definePermissions("avenmail", ...)`):
  - `avenmail.mail.read`: odczyt i porządkowanie folderów, odczyt wiadomości oraz zarządzanie flagami, przenoszeniem i usuwaniem wiadomości w podłączonych skrzynkach,
  - `avenmail.mail.send`: wysyłanie wiadomości e-mail przez SMTP z podłączonych skrzynek oraz własna nazwa nadawcy i podpis,
  - `avenmail.mailboxes.manage`: dodawanie, testowanie połączenia i odłączanie skrzynek pocztowych.
  - `avenmail.mailboxes.read`: podgląd ustawień skrzynek firmy, bez haseł i wiadomości; działa tylko w trybie wsparcia ([`support-mode.md`](support-mode.md)),
  - Gotowe role (`AVENMAIL_ROLE_TEMPLATES`): `avenmail.user` (Użytkownik AvenMail: `mail.read`, `mail.send`) oraz `avenmail.admin` (Administrator AvenMail: także `mailboxes.manage`).
- **Rejestracja w Core:** `pnpm permissions:register` (`apps/web/scripts/register-permissions.mjs` i `src/server/core-registration.ts`, zakres `core:permissions.register`). Wysyła idempotentnie najpierw manifest uprawnień, potem szablony ról.
- **Sprawdzanie po stronie serwera (`src/server/permissions.ts`):**
  - Pamięć podręczna `createPermissionCache` (maks. 5 minut, jedna instancja na proces w `globalThis.__avenmailPermissionCache`, odświeżana natychmiast po wzroście `authz_rev`).
  - `assertProductAccess` zwraca `403 PRODUCT_ACCESS_REQUIRED`, gdy `"avenmail"` nie ma w `snapshot.products`.
  - `assertPermission`, `assertPermissionScope` i `requireAuthorizedSnapshot` sprawdzają dostęp do produktu oraz wymagane uprawnienia przed warstwą bazy i serwerem poczty.
  - `capabilitiesFromSnapshot` wylicza `Capabilities` (`hasProductAccess`, `readMail`, `sendMail`, `manageMailboxes`) dla `GET /api/v1/me` i `GET /api/v1/me/capabilities`.
- **Kanał zdarzeń Core (`src/server/event-feed.ts` i `src/instrumentation.ts`, ADR-0100):**
  - W środowisku Node.js `register()` uruchamia `startCoreEventPolling()`, gdy `AVEN_EVENT_FEED_INTERVAL_MS > 0` (domyślnie `5000`, `0` wyłącza).
  - Po odebraniu `organization.permissions.changed` natychmiast wywołuje `invalidatePermissionCache({ organizationId, accountId })`.
  - Po odebraniu `organization.account.deactivated` unieważnia pamięć podręczną uprawnień oraz atomowo usuwa wszystkie sesje BFF tego konta z tabeli `auth.sessions`.
  - `organization.employee.anonymized` usuwa dane osoby, a `organization.data_export.requested` i `organization.data_deletion.requested` budzą pętle eksportu i usuwania firmy ([`data-requests.md`](data-requests.md)).
  - Ograniczenie: pamięć podręczna uprawnień działa w pamięci pojedynczego procesu; przed skalowaniem na wiele instancji potrzebna będzie wspólna pamięć podręczna albo osobny kursor na instancję.

## Bezpieczeństwo poczty i interfejs

- **Brak przechowywania treści maili:** wiadomości są pobierane z IMAP na żądanie i nigdy nie trafiają do bazy, logów ani komunikatów błędów.
- **Szyfrowanie haseł (`src/server/crypto.ts`):** hasła skrzynek są szyfrowane kluczem `AVEN_CREDENTIALS_KEY` (AES-256-GCM z kontekstem id skrzynki i konta Monorise) i nigdy nie wracają z API.
- **Ochrona przed SSRF (`packages/mail-engine`):** każde połączenie IMAP/SMTP przechodzi przez `resolveMailHost` (blokada adresów prywatnych i portów spoza listy). Lokalnie i w testach z GreenMail odblokowuje to `AVEN_ALLOW_PRIVATE_MAIL_HOSTS=1`.
- **Wypisanie z listy mailingowej (`unsubscribe.ts`):** jedyne połączenie serwera poza serwerami poczty. Adres pochodzi z nagłówka `List-Unsubscribe` wiadomości odczytanej z IMAP, nigdy z żądania. Tylko `https` na porcie 443, domena zamiast adresu IP, sprawdzony i przypięty publiczny adres, bez przekierowań, ciasteczek i czytania odpowiedzi (RFC 8058). W spamie i przy wykrytym podszywaniu się przycisku nie ma, a bez potwierdzenia osoby nic nie wychodzi.
- **Renderowanie HTML:** treść HTML wiadomości w przeglądarce i na komputerze wyświetla wyłącznie `messageDocument` w ramce bez skryptów (DOMPurify + CSP), a na telefonie `HtmlMessage` ([`mobile.md`](mobile.md)). Zdalne obrazy ładują się dopiero po zgodzie osoby. Kolory, ramkę i kodowanie opisuje [`message-content.md`](message-content.md).
- **Ostrzeżenia o podejrzanych linkach:** czyste reguły w `packages/client/src/display/link-check.ts` działają wyłącznie na urządzeniu: inny widoczny adres, nazwa użytkownika w adresie, publiczne IP i nazwy z podobnymi literami. Adresy rozbiera `link-address.ts`, bo `URL` w telefonie działa inaczej. Fałszywy alarm jest gorszy niż przeoczenie, więc reguły milczą przy zliczaniu kliknięć z adresem zapisanym wprost, przy znanych usługach wysyłki (`LINK_REWRITERS`) i w sieci firmy; nowy wyjątek dopisz z testem. W przeglądarce i na komputerze `packages/mail-ui/src/lib/link-check.ts` zbiera linki w osobnym, martwym dokumencie `DOMParser` bez pobierania obrazów, a `MessageContent.tsx` pokazuje nad treścią nieusuwalny `Banner` ostrzegawczy.
- **Powłoka UI (`apps/web/src/app/mail/` i `packages/mail-ui`):** korzysta z `appearanceInitScript`, `ThemeProvider`, `ToastProvider` i `TooltipProvider` z `@monorise-team/ui`, obsługuje stany `LoadingView`, `SignIn`, `LoadErrorView`, `NoAccessView` (brak dostępu do produktu lub brak roli) i `SupportView` (tryb wsparcia), ogranicza akcje według `capabilities` i odczytuje parametr `?account=` z linku alertu.

## Pasek boczny i „Ustawienia” (`packages/mail-ui`)

- **Pasek (`AppSidebar.tsx`, `MailSidebar.tsx`):** nagłówek i stopka są takie jak w pozostałych aplikacjach Monorise, a między nimi jest wybór skrzynki, „Napisz” i foldery. Poniżej 760 px pasek zwija się sam, a poniżej 900 px lista i wiadomość są na zmianę, z przyciskiem „Wróć do listy”. Powyżej 900 px okienko czytania może być z prawej strony listy, pod listą albo wyłączone.
- **Przełącznik aplikacji (K-23, ADR-0118):** `AppSwitcher` z listą `apps` z `GET /api/v1/me`. Adresy buduje `lib/app-links.ts` z `@monorise-team/config/apps`; na nieznanym adresie, np. na podglądzie, przełącznik się chowa.
- **„Przełącz konto” (K-01, ADR-0116):** `switchAccountHref` w `lib/access.ts` prowadzi do `/api/auth/sign-in?prompt=select_account`. Adres powrotu zachowuje widok, ale nie `?account=`, bo skrzynka należy do poprzedniej osoby. Przycisk jest też na ekranie „Brak dostępu do AvenMail”.
- **Tylko przeglądarka i osoba z firmy:** w aplikacji na komputer i w trybie wsparcia nie ma przełącznika ani „Przełącz konto”.
- **„Ustawienia” (`SettingsView.tsx`, `g o`):** widok wybiera fragment adresu (`lib/views.ts`). „Wygląd” to `#ustawienia/wyglad` (`g w`), „Poczta” to `#ustawienia/poczta`, a „Skrzynki” to `#ustawienia/skrzynki`: lista skrzynek osoby, dodawanie i odłączanie z uprawnieniem `avenmail.mailboxes.manage`, a nazwa nadawcy i podpis (`MailboxDialog.tsx`) z `avenmail.mail.send`. Nowe ustawienie dodawaj jako sekcję tutaj, a sekcje całej firmy na końcu i tylko z uprawnieniem.
- **Załączniki (`Attachments.tsx`, `AttachmentPreview.tsx`):** kafelki z miniaturą albo ikoną rodzaju pliku, a przy pisaniu małe wiersze. Kliknięcie otwiera podgląd zdjęcia, PDF albo zwykłego tekstu w oknie; reszta się pobiera. Rodzaj, kolor, opis i to, co wolno pokazać (`previewType`), ustala `@aven/client/display/files.ts`, wspólny z telefonem. Lista typów do podglądu jest zamknięta i nigdy nie ma na niej HTML ani SVG, bo wykonałyby się pod adresem AvenMail. Miniatury w jednej wiadomości pobierają się same tylko do ustalonej wielkości, a treść plików jest w pamięci okna przez 2 minuty (`lib/attachments.ts`).
- **Działania na wiadomościach (`lib/message-actions.ts`, `MessageMenu.tsx`):** jedno miejsce dla paska zaznaczonych, menu pod prawym przyciskiem, przycisków przy wiadomości, przeciągania na folder i skrótów. Lista zmienia się od razu, a po błędzie wraca. Po przeniesieniu jest „Cofnij”, a usunięcie na stałe zawsze o to pyta. Nowe działanie dodawaj w tych plikach, nie w pojedynczym przycisku.
- **Foldery (`FolderRows.tsx`, `FolderDialogs.tsx`, `lib/folder-actions.ts`):** pasek pokazuje foldery systemowe, a pod nimi drzewo folderów osoby. Menu „…” i prawy przycisk mają oznaczenie wszystkich jako przeczytane, nowy podfolder, zmianę nazwy, przeniesienie, usunięcie oraz opróżnienie Kosza i Spamu. Drzewo, dozwolone nazwy i teksty pytań są w `@aven/client/display/folders.ts`, wspólne z telefonem. Po zmianie nazwy albo miejsca otwarty folder zostaje otwarty pod nową ścieżką, a po usunięciu widać Odebrane. Zwinięte foldery pamięta przeglądarka jako skróty, bez nazw (`lib/collapsed-folders.ts`).
- **Zaznaczanie i widok listy (`MessageList.tsx`, `@aven/client/display/list-view.ts`):** kółko w miejscu avatara, Ctrl albo ⌘ i kliknięcie, Shift i kliknięcie dla zakresu, `Ctrl+A` dla całej widocznej listy. Zaznaczenie i zwinięte grupy należą do jednej listy (`listKey`), więc znikają po zmianie folderu, skrzynki, filtru, grupowania albo wyszukiwania. Przycisk „Widok listy” w nagłówku listy otwiera menu z filtrami („Wszystkie”, „Nieprzeczytane”, „Z gwiazdką”, „Z załącznikiem”, „Przeczytane”) oraz grupowaniem („Według daty”, „Według nadawcy” albo „Według odbiorcy” w Wysłanych i Wersjach roboczych, „Bez grup”). Filtr dopisuje warunek na początku zapytania wyszukiwania (`filteredSearch`) bez zmiany pola wyszukiwania i resetuje się po zmianie folderu albo skrzynki. Przyklejone nagłówki grup można zwijać; `J`/`K`, zakres z Shift i `Ctrl+A` korzystają z `visibleThreads`, więc pomijają zwinięte wiersze.
- **Skróty poczty (`MailApp.tsx`):** `j` i `k` następna i poprzednia, `x` zaznacz, `e` archiwizuj, `v` przenieś, `!` spam, `#` albo Delete usuń, `s` gwiazdka, `u` przeczytana albo nie, `r`, `a` i `f` odpowiedź i przekazanie, `c` nowa wiadomość, `Ctrl`/`⌘` + `P` drukuj otwartą wiadomość (tylko w przeglądarce), `/` szukaj, Escape odznacza albo zamyka. W oknie pisania działają `Ctrl`/`⌘` + `Enter` (wyślij) oraz `Ctrl`/`⌘` + `Shift` + `Enter` (wyślij i archiwizuj). Działają na zaznaczonych, a gdy nic nie jest zaznaczone, na otwartej wiadomości. W „Ustawieniach” nie działają, żeby nie zmienić niewidocznej poczty. Nowy skrót dopisz też do ściągi w `lib/shortcuts.ts`, którą otwiera `?`.
- **Paleta poleceń (`MailCommands.tsx`, Ctrl albo ⌘ i K):** działania bierze z `messageEntries` w `MessageMenu.tsx`, czyli z tego samego miejsca co menu, a do nich dodaje foldery, skrzynki i ustawienia. Tekst, który nie pasuje do żadnego polecenia, szuka w otwartym folderze.
- **Okno pisania (`Composer.tsx`, `RichText.tsx`):** edytor z formatowaniem (TipTap), obrazy w treści i zwinięty cytat z wyglądem oryginału. Szkic dla edytora robią `richNew`, `richReply`, `richForward` i `richDraft` (zapisana wersja) z `lib/rich-drafts.ts`. Pierwsze trzy wstawiają podpis skrzynki jako zwykłą treść nad cytatem, zawsze przez `cleanSignature`; wiadomość z samym podpisem jest pusta, więc nie tworzy wersji roboczej. Zasady opisuje [message-content.md](message-content.md#pisanie-z-formatowaniem).
- **Pole odbiorców (`AddressField.tsx`):** każdy adres to osobny element, a przy pisaniu wysuwają się osoby z ostatniej poczty tej skrzynki (`listContacts`: tylko koperty z Wysłanych i Odebranych, najpierw osoby, do których się pisze). Lista osób jest tylko w pamięci karty, a w bazie nic nie zostaje. Stan pola to czyste funkcje z `@aven/client/display` (`contacts.ts`), z których korzysta też telefon; na zewnątrz pole oddaje zwykły tekst, więc wersje robocze i wysyłka działają jak dotąd.
- **Wysyłanie z „Cofnij” (`lib/outbox.ts`):** okno pisania zamyka się od razu, a wiadomość czeka w pamięci karty tyle sekund, ile ustawi osoba (domyślnie 5), i do tego czasu leży w wersjach roboczych. Cofnięta albo odrzucona wraca do okna pisania z powodem. Przed wylogowaniem czekające wiadomości wychodzą, a przy zamykaniu karty przeglądarka ostrzega.
- **Drukowanie (`lib/print.ts`):** „Drukuj” w menu otwartej i rozwiniętej wiadomości oraz `Ctrl`/`⌘` + `P` otwierają systemowe okno druku przez ramkę poza ekranem, bez skryptów (`sandbox="allow-same-origin allow-modals"`). Treść składa `messageDocument` w oryginalnych kolorach na bieli, a nad nią jest nagłówek, pod nią nazwy plików. Historia jest rozwinięta, a obrazy z internetu drukują się tylko wtedy, gdy osoba pokazała je w tej wiadomości. W aplikacji na Maca druku nie ma: WKWebView nie drukuje podramki, a `WebviewWindow::print()` z Tauri wydrukowałoby całe okno.
- **„Wyślij i archiwizuj” (`Composer.tsx`, `lib/outbox.ts`, `lib/message-actions.ts`):** drugi przycisk przy odpowiedzi (`Ctrl`/`⌘` + `Shift` + `Enter`), gdy wiadomość leży poza Archiwum, Całą pocztą, Wysłanymi i Wersjami roboczymi. Skrzynka, folder i wiadomości rozmowy są zapamiętane tylko w stanie okna pisania i wracają do niego po „Cofnij” albo błędzie. Przeniesienie rusza dopiero po udanym wysłaniu, zawsze z zapamiętanego folderu, a wylogowanie na nie czeka.
- **Nowa poczta (`lib/new-mail.ts`):** foldery sprawdzamy co minutę (w tle bez powiadomień co 5 minut). Nową wiadomość poznajemy po `uidNext` folderu i dopiero wtedy pobieramy listę. Po odrzuconym haśle nie pytamy dalej sami, bo dostawca mógłby zablokować skrzynkę. Powiadomienia przeglądarki włącza osoba; działają, gdy AvenMail jest otwarty w tle.
- **Rozmowy (`packages/mail-engine/src/threads.ts`, `Conversation.tsx`):** wiadomość i odpowiedzi na nią są jednym wierszem na liście i jedną rozmową po otwarciu (razem z własnymi odpowiedziami z Wysłanych i wiadomościami z Archiwum). Grupowanie używa wyłącznie nagłówków `Message-ID`, `In-Reply-To` i `References` (nigdy tematu), bez zapisywania w bazie; wersje robocze zostają osobno. Działania z listy i paska dotyczą całej rozmowy w tym folderze, a gwiazdka i „nieprzeczytana” z paska tylko otwartej wiadomości. Wiadomości nieprzeczytane w chwili otwarcia mają w rozmowie kropkę. Tryb wsparcia nie ma dostępu do rozmów.
- **Ustawienia na urządzeniu (`lib/preferences.ts`):** położenie okienka czytania, moment oznaczania wiadomości jako przeczytanej, domyślną odpowiedź pod `r`, grupowanie w rozmowy, grupowanie listy (`listGrouping`), czas na „Cofnij” i powiadomienia zapisuje przeglądarka. Nie trafiają tam adresy ani nic ze skrzynki.

## Aplikacja na komputer (`apps/desktop`)

- **Sesja (`src/session.ts`):** `createAppSession` i `createAppSignIn` z `@monorise-team/auth/app`, te same co na telefonie. Ekran logowania Core otwiera się w przeglądarce systemowej i wraca na `http://127.0.0.1:<port>/oauth/callback`, gdzie powłoka Tauri czeka najwyżej 5 minut. „Anuluj” (`oauth_cancel`) i nowe logowanie kończą to czekanie od razu. Logowanie zawsze pokazuje wybór konta (ADR-0116), bo przeglądarka pamięta poprzednią osobę.
- **Tokeny:** osobne dla API AvenMail i Core API, tylko w pamięci okna. W systemowym sejfie leży sam token odświeżania.
- **Profil (`src/client.ts`):** osoba i firma z `GET /core/v1/me` w Core API, a możliwości z `GET /api/v1/me/capabilities`. Trasa `GET /api/v1/me` odpowiada aplikacjom 403, więc `client.session.me` jest tu podmienione.
- **Pobrane pliki (`src/files.ts`, polecenie `save_download`):** powłoka zapisuje załącznik w folderze „Pobrane” pod wolną nazwą i oznacza go jako pobrany z internetu, żeby system ostrzegł przed uruchomieniem programu. Okno nie ma dostępu do innych folderów.
- **Uprawnienia okna (`src-tauri/capabilities/default.json`):** zapytania przez Tauri mogą iść tylko do serwera logowania Core i pod `/core/v1/me`. Nowe zapytanie do Core API wymaga dopisania adresu tutaj, a bez niego okno go nie wyśle.

## Polecenia robocze

```bash
pnpm install && pnpm setup:env && pnpm db:up && pnpm db:migrate
pnpm permissions:register                  # rejestracja uprawnień i gotowych ról w MonoriseCore
pnpm openapi                               # generowanie openapi/avenmail-api.json
pnpm openapi:check                         # weryfikacja aktualności openapi/avenmail-api.json
pnpm mail:test-server                      # GreenMail: IMAP 3143, SMTP 3025
pnpm dev                                   # aven.localhost:3000 i aven-mail.localhost:3000
AVEN_TEST_IMAP_HOST=127.0.0.1 pnpm check   # pełne kontrole (wymaga pnpm db:up i GreenMail)
AVEN_TEST_IMAP_HOST=127.0.0.1 pnpm test    # testy we wszystkich paczkach
pnpm shared:update                         # aktualizacja paczek @monorise-team/* do jednej wersji
```
