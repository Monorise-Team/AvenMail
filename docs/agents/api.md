# API, kontrakty i testy AvenMail

API AvenMail działa pod ścieżką `/api/v1/*` na hoście `aven.monorise.studio` (lokalnie `http://aven.localhost:3000/api/v1`).

## Standard odpowiedzi i obsługa tras (`apps/web/src/server/api.ts`)

- Każda trasa w `apps/web/src/app/api/v1/**/route.ts` jest opakowana w `route()` z `src/server/api.ts`.
- Każda odpowiedź ustawia `Cache-Control: no-store` i używa koperty `{ data, meta: { requestId }, error }` (ADR-0044); odpowiedzi `204` zwracają puste ciało. Trasa, która odda `Response`, wysyła plik bez koperty, z tymi samymi nagłówkami.
- Błędy domenowe rzucane są przez `ApiFailure(status, code, message, details)` ze stałymi kodami `ERROR_CODES` z `@aven/contracts` (`UNAUTHENTICATED`, `PRODUCT_ACCESS_REQUIRED`, `PERMISSION_DENIED`, `VALIDATION_FAILED`, `NOT_FOUND`, `CONFLICT`, `RATE_LIMITED`, `CLIENT_VERSION_UNSUPPORTED`, `PAYLOAD_TOO_LARGE`, `MAIL_AUTH_FAILED`, `MAIL_CONNECTION_FAILED`, `MAIL_HOST_NOT_ALLOWED`, `MAIL_TIMEOUT`, `MAIL_REJECTED`, `UNSUBSCRIBE_FAILED`, `INTERNAL_ERROR`).
- Błędy `MailError`, `ZodError`, `AuthError`, `PermissionError`, `CoreApiError` i `CoreMachineTokenError` są automatycznie mapowane na spójne kody HTTP i polskie komunikaty bez ujawniania treści maili, haseł ani tokenów.
- Żądania mutujące z ciasteczkiem sesji (bez nagłówka `Authorization`) przechodzą kontrolę `assertSameOrigin` (CSRF). Dla pochodzeń z `AVEN_ALLOWED_ORIGINS` dokładane są nagłówki CORS.
- Aplikacja na telefon podaje swoją wersję w nagłówku `X-Monorise-Client` (np. `avenmail-mobile/1.2.0`). `AVEN_MOBILE_MIN_VERSION=1.2.0` na serwerze zatrzymuje starsze wersje: każda trasa odpowiada `426 CLIENT_VERSION_UNSUPPORTED`, także publiczne `GET /api/v1/health` (ADR-0047, `src/server/client-version.ts`). Bez tej zmiennej nic nie blokujemy.

## Autoryzacja w aplikacji (`apps/web/src/server/permissions.ts`)

Każda chroniona trasa poza `GET /api/v1/me` i `GET /api/v1/me/capabilities` wymaga obecności produktu `"avenmail"` w migawce uprawnień z MonoriseCore (inaczej zwraca `403 PRODUCT_ACCESS_REQUIRED`) oraz właściwego uprawnienia (inaczej `403 PERMISSION_DENIED`):

- Lista skrzynek (`GET /api/v1/accounts`): dostęp do produktu i co najmniej jedno uprawnienie z zestawu `avenmail.*`.
- Dodawanie, testowanie i usuwanie skrzynek (`POST /api/v1/accounts`, `POST /api/v1/accounts/test`, `DELETE /api/v1/accounts/{id}`): `avenmail.mailboxes.manage`.
- Nazwa nadawcy i podpis skrzynki (`PATCH /api/v1/accounts/{id}`): `avenmail.mail.send`, bo połączenie i hasło się nie zmieniają. Trasa jest zamknięta w trybie wsparcia.
- Foldery i operacje na wiadomościach (`GET/POST/PATCH/DELETE /folders`, `POST /folders/messages`, `GET /messages`, `POST /messages/search`, `GET/PATCH/DELETE /messages/{uid}`, `GET /messages/{uid}/details`, `GET /messages/{uid}/thread`, `GET /messages/{uid}/source`, `POST /messages/{uid}/move`, `POST /messages/{uid}/unsubscribe`, `POST /messages/batch`), pobranie załącznika, spis plików (`GET /attachments`) i spis nadawców newsletterów (`GET /newsletters`): `avenmail.mail.read`.
- Wysyłka wiadomości (`POST /api/v1/accounts/{id}/send`): `avenmail.mail.send`, a z plikami ze skrzynki albo z `draft` także `avenmail.mail.read`.
- Odpowiedź na zaproszenie na spotkanie (`POST /api/v1/accounts/{id}/messages/{uid}/invitation`): `avenmail.mail.read` i `avenmail.mail.send` (wspólny limit wysyłki 60/h na osobę). Trasa jest zamknięta w trybie wsparcia.
- Wersje robocze (`POST /api/v1/accounts/{id}/drafts`, `DELETE /api/v1/accounts/{id}/drafts/{uid}`): `avenmail.mail.send`; zapis z plikami ze skrzynki albo z `replaces` oraz usuwanie wymagają także `avenmail.mail.read`. Obie trasy są zamknięte w trybie wsparcia.
- Osoby do podpowiedzi przy pisaniu (`GET /api/v1/accounts/{id}/contacts`): `avenmail.mail.read` i `avenmail.mail.send`. Trasa jest zamknięta w trybie wsparcia.
- Szablony i podpis firmowy (`GET /templates`, `GET /company-signature`): `avenmail.mail.send` albo `avenmail.templates.manage`. Osobisty szablon zmienia tylko jego autor, także z `avenmail.mail.send`. Szablon firmowy (`scope: "company"`) i podpis firmowy zmienia osoba z `avenmail.templates.manage` w zakresie całej firmy.
- Zaufani nadawcy (`/trusted-senders`): `avenmail.mail.read`, tylko własna lista.
- Każda operacja na zapisanej skrzynce dodatkowo działa w transakcji `withUser` (RLS ogranicza odczyt wyłącznie do właściciela skrzynki w jego firmie). Gdy operacja na podłączonej skrzynce zwróci `MAIL_AUTH_FAILED`, pomocnik `withConnectedMailbox` zleca best-effort powiadomienie `avenmail.alerts` w Core.

## Katalog tras (`/api/v1`)

### System i sesja

| Metoda i ścieżka              | Uwierzytelnienie            | Opis                                                                                                                                                                                                       |
| ----------------------------- | --------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/v1/health`          | Publiczna                   | Zwraca `{ status: "ok", version }` bez odpytywania bazy, skrzynek i MonoriseCore.                                                                                                                          |
| `GET /api/v1/me`              | Sesja BFF (`sessionCookie`) | Pobiera profil osoby i firmy z Core (`GET /core/v1/me`) oraz `capabilities` (`hasProductAccess`, `readMail`, `sendMail`, `manageMailboxes`). Wywołania z tokenem `Bearer` dostają `403 PERMISSION_DENIED`. |
| `GET /api/v1/me/capabilities` | `user`                      | Te same `capabilities` dla aplikacji na komputer i telefon, które profil osoby i firmy czytają bezpośrednio z Core API. Osoba bez produktu dostaje `hasProductAccess: false`.                              |

`GET /api/v1/me` zwraca też:

- `apps` (`products`, `portal`): aplikacje osoby z Core do przełącznika (ADR-0118), puste w trybie wsparcia,
- `support`: koniec dostępu operatora Monorise albo `null` u zwykłej osoby.

### Tryb wsparcia

| Metoda i ścieżka                | Uwierzytelnienie            | Uprawnienie               | Opis                                                                                                                                   |
| ------------------------------- | --------------------------- | ------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/v1/support/mailboxes` | Sesja BFF w trybie wsparcia | `avenmail.mailboxes.read` | Ustawienia skrzynek całej firmy, bez haseł, folderów i wiadomości ([`support-mode.md`](support-mode.md)). Osoba z firmy dostaje `403`. |

Trasy logowania BFF (poza `/api/v1`, bez koperty JSON): `GET /api/auth/sign-in`, `GET /api/auth/callback`, `POST /api/auth/sign-out`.

### Skrzynki pocztowe

| Metoda i ścieżka               | Uwierzytelnienie | Uprawnienie                 | Opis                                                                            |
| ------------------------------ | ---------------- | --------------------------- | ------------------------------------------------------------------------------- |
| `GET /api/v1/accounts`         | `user`           | dowolne `avenmail.*`        | Lista podłączonych skrzynek zalogowanej osoby w jej firmie (bez haseł).         |
| `POST /api/v1/accounts`        | `user`           | `avenmail.mailboxes.manage` | Weryfikuje połączenie IMAP/SMTP, szyfruje hasło i zapisuje skrzynkę (`201`).    |
| `POST /api/v1/accounts/test`   | `user`           | `avenmail.mailboxes.manage` | Sprawdza logowanie do IMAP i SMTP bez zapisywania danych w bazie.               |
| `PATCH /api/v1/accounts/{id}`  | `user`           | `avenmail.mail.send`        | Zmienia nazwę nadawcy i podpis (HTML do 20 000 znaków). Pusty napis usuwa.      |
| `DELETE /api/v1/accounts/{id}` | `user`           | `avenmail.mailboxes.manage` | Usuwa konfigurację skrzynki z AvenMail (u dostawcy poczty pozostaje bez zmian). |

### Szablony, podpis firmowy i zaufani nadawcy

| Metoda i ścieżka                      | Uwierzytelnienie | Uprawnienie                                         | Opis                                                                                           |
| ------------------------------------- | ---------------- | --------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| `GET /api/v1/templates`               | `user`           | `avenmail.mail.send`                                | Osobiste szablony osoby i szablony firmowe.                                                    |
| `POST /api/v1/templates`              | `user`           | `mail.send`, dla firmowego także `templates.manage` | Nowy szablon (`201`), najwyżej 100 osobistych na osobę i 100 firmowych na firmę (potem `409`). |
| `PATCH /api/v1/templates/{id}`        | `user`           | jak wyżej                                           | Zmienia nazwę, temat albo treść. Rodzaju szablonu nie da się zmienić.                          |
| `DELETE /api/v1/templates/{id}`       | `user`           | jak wyżej                                           | Usuwa szablon.                                                                                 |
| `GET /api/v1/company-signature`       | `user`           | `avenmail.mail.send`                                | Wzór podpisu firmowego albo `null`.                                                            |
| `PUT /api/v1/company-signature`       | `user`           | `avenmail.templates.manage`                         | Zapisuje wzór podpisu. Pusta treść go usuwa.                                                   |
| `GET /api/v1/trusted-senders`         | `user`           | `avenmail.mail.read`                                | Adresy, od których osoba zawsze pokazuje obrazy.                                               |
| `POST /api/v1/trusted-senders`        | `user`           | `avenmail.mail.read`                                | Dodaje adres, najwyżej 500 na osobę. Drugi raz ten sam adres niczego nie zmienia.              |
| `DELETE /api/v1/trusted-senders/{id}` | `user`           | `avenmail.mail.read`                                | Usuwa jeden adres.                                                                             |
| `DELETE /api/v1/trusted-senders`      | `user`           | `avenmail.mail.read`                                | Czyści całą listę.                                                                             |

Wszystkie są zamknięte w trybie wsparcia. Zasady pól i obrazów opisuje [`message-content.md`](message-content.md).

### Foldery, wiadomości i wysyłka

| Metoda i ścieżka                                                      | Uwierzytelnienie | Uprawnienie                                 | Opis                                                                                                                                         |
| --------------------------------------------------------------------- | ---------------- | ------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/v1/accounts/{id}/folders`                                   | `user`           | `avenmail.mail.read`                        | Lista folderów IMAP z liczbą nieprzeczytanych i numerem następnej wiadomości (`uidNext`).                                                    |
| `POST /api/v1/accounts/{id}/folders`                                  | `user`           | `avenmail.mail.read`                        | Nowy folder (`{ name, parent }`, `201`); zwraca jego ścieżkę.                                                                                |
| `PATCH /api/v1/accounts/{id}/folders`                                 | `user`           | `avenmail.mail.read`                        | Nowa nazwa albo miejsce folderu razem z podfolderami (`{ path, name, parent? }`); zwraca nową ścieżkę.                                       |
| `DELETE /api/v1/accounts/{id}/folders`                                | `user`           | `avenmail.mail.read`                        | Usunięcie folderu z podfolderami (`?folder=...`); wiadomości trafiają do Kosza.                                                              |
| `POST /api/v1/accounts/{id}/folders/messages`                         | `user`           | `avenmail.mail.read`                        | Wszystkie wiadomości folderu: `read` oznacza jako przeczytane, `empty` opróżnia Kosz albo Spam.                                              |
| `GET /api/v1/accounts/{id}/contacts`                                  | `user`           | `avenmail.mail.read` i `avenmail.mail.send` | Najwyżej 500 osób z nagłówków ostatnich wiadomości w Wysłanych i Odebranych, od najczęstszych (limit 60/h na osobę).                         |
| `GET /api/v1/accounts/{id}/messages`                                  | `user`           | `avenmail.mail.read`                        | Strona nagłówków i podglądów wiadomości z folderu (`folder`, `page`, `pageSize`).                                                            |
| `POST /api/v1/accounts/{id}/messages/search`                          | `user`           | `avenmail.mail.read`                        | Wyszukiwanie wiadomości w folderze przez IMAP SEARCH, także z warunkami (POST, żeby fraza nie trafiała do URL).                              |
| `GET /api/v1/accounts/{id}/messages/{uid}`                            | `user`           | `avenmail.mail.read`                        | Pełna treść pojedynczej wiadomości pobrana na żądanie z IMAP (`?folder=...`).                                                                |
| `GET /api/v1/accounts/{id}/messages/{uid}/details`                    | `user`           | `avenmail.mail.read`                        | Nagłówki wiadomości i wynik sprawdzenia nadawcy (`?folder=...`).                                                                             |
| `GET /api/v1/accounts/{id}/messages/{uid}/thread`                     | `user`           | `avenmail.mail.read`                        | Wiadomości tej samej rozmowy ze skrzynki, od najstarszej do najnowszej, bez zapisu w bazie (`?folder=...`).                                  |
| `GET /api/v1/accounts/{id}/messages/{uid}/source`                     | `user`           | `avenmail.mail.read`                        | Źródło wiadomości (`.eml`) do pobrania, bez koperty JSON, do 25 MB (`?folder=...`).                                                          |
| `PATCH /api/v1/accounts/{id}/messages/{uid}`                          | `user`           | `avenmail.mail.read`                        | Aktualizacja flag `seen` i `flagged` wiadomości w folderze (`?folder=...`).                                                                  |
| `DELETE /api/v1/accounts/{id}/messages/{uid}`                         | `user`           | `avenmail.mail.read`                        | Przeniesienie wiadomości do kosza albo trwałe usunięcie z kosza (`?folder=...`).                                                             |
| `POST /api/v1/accounts/{id}/messages/{uid}/move`                      | `user`           | `avenmail.mail.read`                        | Przeniesienie wiadomości do docelowego folderu IMAP (`?folder=...`, `{ to }`).                                                               |
| `POST /api/v1/accounts/{id}/messages/{uid}/unsubscribe`               | `user`           | `avenmail.mail.read`                        | Prośba o wypisanie z listy mailingowej (`?folder=...`), adres z nagłówka wiadomości; najwyżej 60 na godzinę.                                 |
| `POST /api/v1/accounts/{id}/messages/{uid}/invitation`                | `user`           | `avenmail.mail.read` i `avenmail.mail.send` | Odpowiedź na zaproszenie na spotkanie (`?folder=...`, `{ answer }`, iMIP `REPLY`) wyłącznie do organizatora z wiadomości; limit jak wysyłka. |
| `POST /api/v1/accounts/{id}/messages/batch`                           | `user`           | `avenmail.mail.read`                        | Jedno działanie na najwyżej 200 wiadomościach z folderu: znaczniki, przeniesienie, archiwum albo usunięcie.                                  |
| `GET /api/v1/accounts/{id}/messages/{uid}/attachments/{attachmentId}` | `user`           | `avenmail.mail.read`                        | Plik z wiadomości do pobrania, bez koperty JSON (`?folder=...`).                                                                             |
| `GET /api/v1/accounts/{id}/attachments`                               | `user`           | `avenmail.mail.read`                        | Spis plików z wiadomości, od najnowszych, bez ich zawartości (`?folder=...&since=RRRR-MM-DD&page=...`).                                      |
| `GET /api/v1/accounts/{id}/newsletters`                               | `user`           | `avenmail.mail.read`                        | Nadawcy, z których list da się wypisać, z numerami swoich wiadomości (`?folder=...&since=RRRR-MM-DD`); najwyżej 30 na minutę.                |
| `POST /api/v1/accounts/{id}/drafts`                                   | `user`           | `avenmail.mail.send`                        | Zapis wersji roboczej w folderze wersji roboczych IMAP (limit 600/h na osobę; `replaces` i `attachments` wymagają też `avenmail.mail.read`). |
| `DELETE /api/v1/accounts/{id}/drafts/{uid}`                           | `user`           | `avenmail.mail.send` + `avenmail.mail.read` | Trwałe usunięcie jednej wersji roboczej (`?folder=...`), wyłącznie gdy leży w folderze wersji roboczych i ma flagę `\Draft`.                 |
| `POST /api/v1/accounts/{id}/send`                                     | `user`           | `avenmail.mail.send`                        | Wysłanie wiadomości przez SMTP, zapis kopii w folderze Wysłane (gdy serwer nie robi tego sam) i usunięcie `draft`.                           |

### Foldery

- `packages/mail-engine/src/folders.ts` zmienia tylko foldery założone przez osobę. Folder z rolą (Odebrane, Kosz i podobne) oraz taki, w którym on leży, daje `VALIDATION_FAILED`, a zajęta nazwa `CONFLICT`. Komunikaty błędów nie zawierają nazw folderów.
- Rolę daje najpierw serwer poczty (`SPECIAL-USE`), a nazwa liczy się tylko na najwyższym poziomie albo wprost w Odebranych (`roles.ts`). Jedna rola należy do jednego folderu, więc „Klienci / Archiwum” zostaje zwykłym folderem.
- Usunięcie zaczyna od najgłębszego podfolderu: wiadomości trafiają do Kosza, a folder znika dopiero wtedy, gdy jest pusty. Bez Kosza albo wewnątrz niego wiadomości znikają na stałe, a w Gmailu (etykiety) zostają w „Całej poczcie”.
- GreenMail zmienia nazwę folderu tylko w tym samym miejscu, a przeniesienie do innego nadrzędnego zrywa mu połączenie. Przenoszenie sprawdza więc test na sztucznym kliencie w `packages/mail-engine/test/folders.test.ts`.

### Wiele wiadomości naraz

- `POST /messages/batch` (`changeMessages` w `packages/mail-engine`) robi wszystko w jednym połączeniu i jednym poleceniu IMAP. Trasy dla jednej wiadomości używają tej samej funkcji.
- Archiwum to folder z rolą `archive`, w Gmailu „Cała poczta”, a gdy skrzynka nie ma żadnego, serwer zakłada `Archive`.
- `moved.uids` to numery wiadomości w nowym folderze, potrzebne do „Cofnij”. Lista jest pusta, gdy serwer poczty ich nie podaje (bez `UIDPLUS`), i wtedy nie pokazujemy „Cofnij”.
- Serwer poczty układa folder według dodania. Każdą stronę listy sortujemy więc według daty, żeby cofnięta wiadomość wróciła na swoje miejsce. Uszkodzoną datę nadawcy zastępuje data przyjęcia przez serwer.

### Treść z formatowaniem

- `POST /send` i `POST /drafts` przyjmują obok `text` opcjonalne `html` (najwyżej 4 000 000 znaków) z całą treścią i cytatem. `text` podaj zawsze: czytają go programy bez HTML.
- Obrazy w `html` mają adres `data:image/…;base64,…`. Serwer wysyła je jako części wiadomości, a `GET …/messages/{uid}` oddaje je znowu jako `data:`.
- HTML czyści aplikacja: przy pisaniu `quotedMessage`, przy czytaniu `messageDocument` albo `cleanMessageHtml`. Serwer nie zmienia go poza obrazami i nigdy nie pokazuje sam.

### Wersje robocze

- Zapisujemy je wyłącznie w folderze wersji roboczych na serwerze poczty (IMAP, flagi `\Draft` i `\Seen`; gdy folderu nie ma, serwer tworzy `Drafts`), nigdy w bazie AvenMail.
- Pole `replaces` oraz `DELETE /drafts/{uid}` usuwają na stałe tylko wiadomość leżącą w folderze wersji roboczych z flagą `\Draft`. Błąd usunięcia starej wersji nie przerywa zapisu nowej ani wysyłki.
- Załączniki z zastępowanej wersji odczytujemy przed zapisem nowej. Limit zapisu to 600 na godzinę na osobę.
- Trasy wersji roboczych nie trafiają do `SUPPORT_ROUTES`, więc pozostają zamknięte w trybie wsparcia.

### Załączniki (`apps/web/src/server/attachments.ts`)

Przykład: Ewa z biura rachunkowego przysyła Annie fakturę w PDF, Anna ją otwiera i przekazuje Piotrowi.

- **Numer pliku** (`Attachment.id`) to numer części wiadomości z IMAP, np. `2` albo `1.2`. `inline` mają tylko obrazy, które naprawdę widać w treści; reszta jest na liście plików, także PDF, który Apple Mail oznacza jako wstawiony.
- **Pliki są w pamięci tylko na czas żądania.** Nie zapisuj ich w bazie, w magazynie plików ani w logach. Nazwa pliku to też treść maila.
- **Pobieranie** zawsze jako `Content-Disposition: attachment` z `sandbox` w CSP, bo HTML albo SVG od obcej osoby nie może otworzyć się pod adresem AvenMail.
- **Tylko potrzebne części:** `getAttachments` prosi serwer poczty o same części z plikami (`BODY.PEEK[2.MIME]` i `BODY.PEEK[2]`), więc miniatura jednego zdjęcia nie ściąga całej wiadomości. Gdy serwer albo budowa wiadomości na to nie pozwala, czyta całą.
- **Wysyłanie:** `POST /send` przyjmuje JSON albo `multipart/form-data` z polem `message` (ten sam JSON) i plikami `files`. Pliki, które już są w skrzynce, podaje się w `message.attachments` jako `{ folder, uid, id }` i serwer bierze je prosto z IMAP, więc „Przekaż dalej” niczego nie pobiera na urządzenie.
- **Spis plików** (`GET /attachments`, `packages/mail-engine/src/files.ts`) powstaje z samej budowy wiadomości (`BODYSTRUCTURE`), bez pobierania treści i bez zapisu w bazie. Bez `folder` obejmuje Odebrane, Wysłane i Archiwum, a w Gmailu „Całą pocztę”. Strona liczy wiadomości, a nie pliki, a z jednego folderu bierzemy najwyżej 5000 ostatnio dodanych wiadomości z plikami. Rozmiar jest obliczony z zapisu base64, więc może różnić się o bajt.
- **Limit** to 25 MB razem (`MAX_ATTACHMENTS_BYTES`), potem `413 PAYLOAD_TOO_LARGE`. `proxyClientMaxBodySize` w `next.config.ts` musi być większe, bo inaczej Next.js ucina treść bez błędu.
- **Nazwy z telefonu** Expo zapisuje przez `encodeURIComponent`, więc `readSendRequest` odczytuje je tylko dla klienta `avenmail-mobile`.

### Newslettery (`packages/mail-engine/src/newsletters.ts`)

- Spis powstaje z samych nagłówków wiadomości, które mają `List-Unsubscribe`, bez treści i bez zapisu w bazie. Obejmuje najwyżej 3000 ostatnio dodanych takich wiadomości z jednego folderu. Gdy serwer poczty nie umie szukać po tym nagłówku, przeglądamy 1000 ostatnio dodanych.
- `uids[0]` to najnowsza wiadomość nadawcy i z niej pochodzą sposoby wypisania. Zwykłe wiadomości tego samego nadawcy, np. o zamówieniu, nie wchodzą do spisu, więc porządki ich nie ruszają.
- W folderze spamu spis jest zawsze pusty, bo wypisanie powiedziałoby spamerowi tylko, że ktoś czyta tę skrzynkę.

## Katalog tras i OpenAPI 3.1

- Jednym źródłem prawdy dla OpenAPI jest `apps/web/src/server/routes.ts` połączony ze schematami Zod z `packages/contracts/src/index.ts`.
- `apps/web/src/server/openapi.ts` generuje deterministyczny dokument OpenAPI 3.1.0 zapisywany w `openapi/avenmail-api.json`.
- Po każdej zmianie tras albo schematów uruchom `pnpm openapi`; CI sprawdza aktualność pliku przez `pnpm openapi:check`.
- Testy w `apps/web/test/contract.test.ts` pilnują, aby `openapi/avenmail-api.json` pokrywał dokładnie wszystkie pliki `route.ts` pod `apps/web/src/app/api/v1/`, nie miał zerwanych ani nieużywanych schematów i spełniał `checkOpenApiDocument` z `@monorise-team/testing`.

## Kontrakty i klient

- `packages/contracts`: wspólne schematy Zod, `ERROR_CODES`, `ApiErrorResponse`, `apiSuccessSchema`, `apiErrorSchema`, `Health`, `Capabilities`, `Me`, schematy skrzynek i wiadomości, dostawcy poczty (`MAIL_PROVIDERS`) oraz `permissions.ts` (`AVENMAIL_PERMISSIONS`, `AVENMAIL_PERMISSION_MANIFEST`, `AVENMAIL_ROLE_TEMPLATES`).
- `packages/client`: `createClient({ baseUrl, getToken, mobileVersion, fetch })` z `health()` i modułami `session`, `support`, `accounts`, `mail`, `templates`, `companySignature` i `trustedSenders`, `profileFromCore` (profil z odpowiedzi Core, wspólny dla serwera i aplikacji na komputer), `ApiError` oraz `@aven/client/display` (teksty, daty, szkice odpowiedzi i strona wiadomości wspólne dla przeglądarki, komputera i telefonu).

## Zestawy testów

Testy bez bazy danych i bez serwera poczty (działają z atrapą `createFakeCore` z `@monorise-team/testing`, bez gniazd TCP):

- `packages/contracts/test/contracts.test.ts`: manifest uprawnień, gotowe role, schematy kopert, skrzynek i wiadomości.
- `packages/client/test/client.test.ts`: klient HTTP, nagłówki, ciasteczka i mapowanie `ApiError`.
- `apps/desktop/test/desktop.test.ts`: logowanie, profil z Core, ponowne uruchomienie, wylogowanie i brak internetu w aplikacji na komputer, ze sztuczną powłoką Tauri.
- `packages/mail-engine/test/hosts.test.ts`: ochrona przed SSRF (`resolveMailHost`, `isPrivateAddress`).
- `packages/mail-engine/test/roles.test.ts`, `folders.test.ts` i `packages/client/test/folders.test.ts`: role folderów, zakładanie, zmiana, przenoszenie, usuwanie i opróżnianie, drzewo, dozwolone nazwy i pytania przed usunięciem.
- `packages/mail-engine/test/search.test.ts`: budowa zapytania `searchQuery` (słowa, duplikaty, limit 8 słów, warunki PL/EN, cudzysłowy, powtarzane warunki i błędne daty) oraz kompilacja przez `imapflow`.
- `packages/mail-engine/test/files.test.ts` i `packages/client/test/mailbox-files.test.ts`: które części wiadomości są plikami oraz łączenie spisów z kilku skrzynek, rodzaje, szukanie i okresy.
- `packages/mail-engine/test/contacts.test.ts`: kolejność osób do podpowiedzi, scalanie nazw, pomijanie własnego adresu i automatów.
- `packages/client/test/contacts.test.ts`: pole adresowe (dzielenie, błędne i powtórzone adresy, wybór podpowiedzi).
- `packages/mail-engine/test/details.test.ts`: parser `Authentication-Results` (Gmail, Microsoft, komentarze, wiele wyników DKIM, sfałszowany drugi nagłówek, brak nagłówka).
- `packages/mail-engine/test/unsubscribe.test.ts` i `packages/client/test/unsubscribe.test.ts`: sposoby wypisania się z nagłówków, odrzucone adresy, treść prośby, przekierowania i sieć prywatna.
- `packages/mail-engine/test/invitations.test.ts` i `packages/client/test/invitation.test.ts`: odczyt zaproszeń Google i Outlook, strefy czasowe, złośliwe pliki, hosty spotkań, budowa odpowiedzi `REPLY` oraz polskie teksty i daty bez strefy.
- `packages/mail-engine/test/threads.test.ts`: parser identyfikatorów wiadomości (`parseMessageIds`) i kompilacja zapytania rozmowy (`buildThreadSearchQuery`) przez `imapflow`.
- `packages/client/test/threads.test.ts`: grupowanie rozmów (iteracyjny union-find, luki w łańcuchu, brak grupowania po temacie, wersje robocze), osoby w wierszu rozmowy i `mayHaveThread`.
- `packages/mail-engine/test/text.test.ts`: kodowanie polskich znaków i tekst podglądu, bez serwera poczty.
- `packages/client/test/newsletters.test.ts`: nadawcy z kilku skrzynek, szukanie, kolejność i sposoby wypisania bez udziału osoby.
- `packages/mail-ui/test/access.test.ts`, `address-field.test.tsx`, `attachments.test.tsx`, `composer.test.tsx`, `details.test.tsx`, `drafts.test.tsx`, `files.test.tsx`, `folders.test.tsx`, `html.test.ts`, `invitation.test.tsx`, `message-actions.test.tsx`, `new-mail.test.tsx`, `newsletters.test.tsx`, `search.test.tsx`, `sending.test.tsx`, `support.test.tsx`, `sidebar.test.tsx`, `sign-in.test.tsx`, `threads.test.tsx`, `unsubscribe.test.tsx`: reguły dostępu w interfejsie, pole odbiorców z podpowiedziami, pobieranie i dodawanie plików, szczegóły wiadomości i źródło jako tekst, automatyczne zapisywanie wersji roboczych, widok „Załączniki”, foldery w pasku bocznym, bezpieczny dokument HTML, działania na wielu wiadomościach, wysyłanie z „Cofnij”, nowa poczta i powiadomienia, wypisanie z kilku newsletterów naraz, paleta poleceń, wyszukiwanie w folderze z podpowiedziami warunków, ekran trybu wsparcia, pasek boczny z „Ustawieniami”, logowanie na komputerze, rozmowy na liście i w czytaniu oraz wypisanie z listy mailingowej.
- `apps/web/test/contract.test.ts`: kontrakt produktu Monorise (`defineProductContractTests` dla wszystkich tras `/api/v1/*`, spójność OpenAPI 3.1).
- `apps/web/test/api.test.ts`: `/health`, `/me`, `/me/capabilities`, blokada za starej aplikacji na telefon, błędy Core, PKCE `/api/auth/sign-in`, ochrona CSRF, blokada `PRODUCT_ACCESS_REQUIRED` i `PERMISSION_DENIED` oraz odświeżanie po `authz_rev`.
- `apps/web/test/permissions.test.ts`: role (`Użytkownik AvenMail`, `Administrator AvenMail`, `Owner`), brak produktu (`403 PRODUCT_ACCESS_REQUIRED`), pamięć podręczna, `authz_rev` i fail-closed `503`.
- `apps/web/test/core-machine.test.ts`, `core-registration.test.ts`, `core-resilience.test.ts`: token maszynowy (w tym `core:notifications.send`), rejestracja manifestu i ról, ponawianie żądań i stronicowanie katalogu.
- `apps/web/test/event-feed.test.ts`: odbiór zdarzeń z Core (`organization.permissions.changed` i `organization.account.deactivated` z usuwaniem sesji BFF), deduplikacja, kursor i konfiguracja `AVEN_EVENT_FEED_INTERVAL_MS`.
- `apps/web/test/notifications.test.ts`: czysta logika `notifyMailboxAlert` (neutralna treść PL, `actionUrl`, `Idempotency-Key`), wywołanie przez `createFakeCore` (ponawianie, błędy 500/sieci, limit czasu, brak danych osobowych w logach) oraz integracja z `runWithConnectedMailbox`.
- `apps/web/test/crypto.test.ts`, `hosts.test.ts`, `client-version.test.ts`, `attachments.test.ts`: szyfrowanie haseł skrzynek, routing po hoście, porównywanie wersji aplikacji na telefon i nazwy plików z telefonu.

Testy wymagające PostgreSQL (i GreenMail dla poczty):

- `packages/db/test/rls.test.ts`: rola `aven_mail_app`, wymuszone RLS na `mail_accounts`, tabele techniczne kanału zdarzeń i brak dostępu do `_prisma_migrations`.
- `packages/db/test/rls-indexes.test.ts`: odczyt każdej tabeli z RLS zaczyna się od indeksu firmy.
- `apps/web/test/data-requests-db.test.ts`: usunięcie danych osoby, eksport i usunięcie danych firmy (K-26) z atrapą Core, bez GreenMail.
- `apps/web/test/support-mode-db.test.ts`: tryb wsparcia (K-24) na prawdziwych trasach, z atrapą Core, bez GreenMail.
- `apps/web/test/tenant-isolation.test.ts`: separacja skrzynek między firmami (`checkTenantIsolation` z `@monorise-team/testing`).
- `apps/web/test/mail-integration.test.ts` i `packages/mail-engine/test/greenmail.test.ts`: testy nazwy nadawcy i podpisu na bazie oraz IMAP/SMTP (w tym `searchMessages`) i pełnego cyklu skrzynek z GreenMail (`AVEN_TEST_IMAP_HOST=127.0.0.1`).
