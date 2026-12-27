# AvenMail

Klient poczty Monorise (ADR-0095): IMAP i SMTP w przeglądarce, na komputerach i telefonach, z jednym silnikiem poczty na serwerze (ADR-0088). Treści maili nie zapisujemy na serwerze, a hasła do skrzynek szyfrujemy. Logowanie, firmy, dostęp do produktu, uprawnienia, kanał zdarzeń i powiadomienia e-mail pochodzą z MonoriseCore (`@monorise-team/auth`, `@monorise-team/sdk`), a baza danych działa na PostgreSQL z Prismą i RLS (ADR-0096).

## Adresy i części

| Część                                          | Co                                                                                                    | Adres                                                                                                    |
| ---------------------------------------------- | ----------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| [`apps/web`](apps/web)                         | Next.js: strona produktu i API `/api/v1`, a pod drugim adresem poczta w przeglądarce                  | `aven.monorise.studio` (`aven.localhost:3000`), `aven-mail.monorise.studio` (`aven-mail.localhost:3000`) |
| [`apps/desktop`](apps/desktop)                 | Vite, React i Tauri 2                                                                                 | Windows, macOS, Linux                                                                                    |
| [`apps/mobile`](apps/mobile)                   | Expo (React Native) z `@monorise-team/mobile`: wiadomości, foldery, pisanie, skrzynki i ustawienia    | iOS, Android                                                                                             |
| [`packages/mail-engine`](packages/mail-engine) | silnik poczty na serwerze: IMAP, SMTP, parsowanie, ochrona przed SSRF                                 |                                                                                                          |
| [`packages/contracts`](packages/contracts)     | typy i schematy API, dostawcy poczty, manifest uprawnień (`definePermissions`) i gotowe role produktu |                                                                                                          |
| [`packages/client`](packages/client)           | typowany klient API oraz teksty i formatowanie wspólne dla wszystkich aplikacji                       |                                                                                                          |
| [`packages/mail-ui`](packages/mail-ui)         | ekrany poczty wspólne dla przeglądarki i komputera (`@monorise-team/ui`)                              |                                                                                                          |
| [`packages/db`](packages/db)                   | baza `aven_mail` (PostgreSQL, port 5434): schemat Prisma, migracje z RLS, `withUser`                  |                                                                                                          |

## Uruchomienie lokalne

Potrzebne: Node.js 24 (`.nvmrc`), pnpm 11, Docker (baza i serwer poczty do testów), działający lokalnie [MonoriseCore](https://github.com/Monorise-Team/MonoriseCore) (logowanie na `localhost:3100` i Core API na `localhost:3200`), a dla aplikacji na komputer [Rust i wymagania Tauri 2](https://v2.tauri.app/start/prerequisites/).

```bash
# raz: dostęp do paczek @monorise-team/* w GitHub Packages
gh auth refresh -h github.com -s read:packages
export GITHUB_PACKAGES_TOKEN=$(gh auth token)

# raz, w MonoriseCore: klient OAuth avenmail-web i jego sekret (apps/auth/.data/oauth-clients.json)
pnpm oauth:seed

pnpm install
pnpm setup:env            # apps/web/.env.local i packages/db/.env; sekret klienta bierze z MonoriseCore
pnpm db:up                # PostgreSQL w Dockerze (kontener aven-mail-database, port 5434)
pnpm db:migrate           # migracje bazy aven_mail i bazy testów aven_mail_test
pnpm permissions:register # rejestracja uprawnień avenmail.* i gotowych ról w MonoriseCore
pnpm mail:test-server     # GreenMail: IMAP 3143, SMTP 3025 (każdy login i hasło działają)
pnpm dev                  # http://aven.localhost:3000 (strona i API) i http://aven-mail.localhost:3000 (poczta)
```

Jeśli repozytorium albo git worktree nie leży obok katalogu `MonoriseCore`, wskaż plik z sekretami OAuth Core zmienną `CORE_OAUTH_SECRETS_FILE` (pełna lista zmiennych w [`.env.example`](.env.example)):

```bash
CORE_OAUTH_SECRETS_FILE=/sciezka/do/MonoriseCore/apps/auth/.data/oauth-clients.json pnpm setup:env
```

Logowanie: AvenMail korzysta z kont Monorise (BFF w ciasteczku `HttpOnly` w przeglądarce, ADR-0098), więc obok musi działać MonoriseCore. Przycisk „Zaloguj się kontem Monorise” prowadzi na ekran logowania Core i z powrotem do poczty.

Skrzynka testowa w GreenMail: dowolny adres, dowolne hasło, IMAP `127.0.0.1:3143`, SMTP `127.0.0.1:3025`, „Bez szyfrowania” (lokalnie dozwolone przez `AVEN_ALLOW_PRIVATE_MAIL_HOSTS=1`).

```bash
pnpm dev:desktop        # aplikacja na komputer (łączy się z http://aven.localhost:3000)
pnpm dev:mobile         # aplikacja na telefon (Expo), łączy się z http://127.0.0.1:3000 (EXPO_PUBLIC_AVEN_API)
```

Logowanie w aplikacjach: przycisk „Zaloguj się kontem Monorise” otwiera ekran logowania Core w przeglądarce systemowej. Aplikacja na komputer odbiera powrót na `http://127.0.0.1:<port>/oauth/callback` (RFC 8252), aplikacja na telefon przez `avenmail://` (w Expo Go przez `exp://127.0.0.1:8081`, dlatego Metro startuje z `--localhost`). Aplikacja na komputer bierze adresy z `VITE_AVEN_API`, `VITE_CORE_AUTH_URL` i `VITE_CORE_API_URL`, a bez nich łączy się z lokalnymi serwerami. Token odświeżania obie trzymają w systemowym sejfie: Pęk kluczy macOS, Credential Manager, Secret Service, Keychain i Keystore na telefonie. Adresy powrotu rejestruje w lokalnym Core `pnpm oauth:seed`.

### AvenMail w przeglądarce i na komputerze

Pasek boczny jest taki jak w pozostałych aplikacjach Monorise: firma i osoba, wybór skrzynki, „Napisz” i foldery, a na dole „Ustawienia”, „Przełącz konto” i „Wyloguj”. „Ustawienia” (skrót `g o`) mają sekcje „Wygląd”, „Poczta” (okienko czytania, oznaczanie jako przeczytane, domyślna odpowiedź, grupowanie w rozmowy, zaufani nadawcy, cofanie wysyłki, powiadomienia i otwieranie w AvenMail adresów e-mail klikniętych na innych stronach), „Szablony” (własne i firmowe oraz wspólny podpis firmy), „Skróty” (zmiana albo wyłączenie klawiszy poczty i przechodzenia na tym urządzeniu) i „Skrzynki”, w której dodajesz i odłączasz skrzynki oraz ustawiasz nazwę nadawcy i podpis. Przełącznik aplikacji i „Przełącz konto” są tylko w przeglądarce. Załączniki to kafelki z miniaturą albo ikoną rodzaju pliku; zdjęcia, PDF i zwykły tekst otwierają się w podglądzie bez pobierania. Widok „Załączniki” zbiera pliki ze wszystkich wiadomości: szukasz po nazwie, osobie, temacie, rodzaju i okresie, a z pliku przechodzisz do wiadomości albo wysyłasz go dalej. Przy kilku skrzynkach „Wszystkie skrzynki” pokazują ich Odebrane na jednej liście, z nazwą skrzynki przy każdej wiadomości; odpowiedź wychodzi ze skrzynki, do której wiadomość przyszła, a w nowej wiadomości wybierasz skrzynkę w polu „Od”. Szukanie w folderze zna warunki i sam je podpowiada (`od:`, `do:`, `temat:`, `ma:załącznik`, `jest:`, `po:`, `przed:`), a „Szczegóły wiadomości” mówią, czy nadawca jest potwierdzony, i pokazują źródło albo zapisują plik `.eml`. Z newslettera wypisujesz się przyciskiem „Wypisz się” przy nadawcy, a widok „Newslettery” zbiera wszystkich takich nadawców: wypisujesz się z kilku list naraz i jednym kliknięciem przenosisz ich wiadomości do Kosza. Zaproszenie na spotkanie ma nad treścią kartę z terminem, miejscem, osobami i linkiem „Dołącz”, a odpowiedź „Będę”, „Może” albo „Nie będę” wychodzi e-mailem do organizatora i zostaje przy wiadomości. Kilka wiadomości naraz zaznaczasz kółkiem albo z Ctrl i Shift, a potem archiwizujesz, przenosisz, także przeciągając na folder, albo usuwasz; przeniesienie da się cofnąć. Foldery zakładasz, zmieniasz, zagnieżdżasz, zwijasz i usuwasz z menu przy ich nazwach; wiadomości z usuniętego folderu trafiają do Kosza. Wiadomość i odpowiedzi na nią układają się w rozmowę: są jednym wierszem na liście i rozwijają się w miejscu po otwarciu, razem z odpowiedziami z Wysłanych i Archiwum. „Z gwiazdką na górze” w menu „Widok listy” trzyma rozmowy z gwiazdką w pierwszej grupie, także te starsze, których lista jeszcze nie wczytała. Cytowana historia pod nowym tekstem jest zwinięta, a przekazane wiadomości widać od razu. Obrazy z internetu są ukryte, dopóki ich nie pokażesz; „Zawsze od tego nadawcy” pokazuje je od razu w kolejnych wiadomościach, ale tylko gdy serwer poczty potwierdził nadawcę. Gdy link udaje inny adres, na przykład „www.mbank.pl” prowadzi do obcej strony, nad treścią jest ostrzeżenie; sprawdzanie odbywa się tylko na urządzeniu osoby. Te same działania są w menu pod prawym przyciskiem, pod klawiszami i w palecie poleceń (Ctrl albo ⌘ i K); listę skrótów pokazuje `?`. Wiadomości piszesz z formatowaniem i obrazami w treści, a cytat w odpowiedzi wygląda jak oryginał. Przyciskiem „Szablon” wstawiasz gotową treść: imię odbiorcy, swoje imię i nazwisko, stanowisko i nazwę firmy AvenMail wpisuje sam, a o brakujące pole zapyta przed wysłaniem. Odpowiedź stoi pod czytaną wiadomością, a nowe wiadomości mają okno w rogu, które nie zasłania listy; możesz pisać kilka naraz, zwijać je do paska i dalej czytać pocztę. Odpowiedź możesz wysłać przyciskiem „Wyślij i archiwizuj”, który od razu odkłada rozmowę do Archiwum, a otwartą wiadomość wydrukować albo zapisać jako PDF (Ctrl albo ⌘ i P, tylko w przeglądarce). W przeglądarce wiadomość otworzysz też w osobnym oknie, na przykład umowę obok pisanej odpowiedzi; zmiany z jednego okna od razu widać w pozostałych. Po „Wyślij” jest kilka sekund na „Cofnij”, a nowa poczta pojawia się sama i liczbą w tytule karty. Zasady opisuje [`docs/agents/architecture.md`](docs/agents/architecture.md).

### AvenMail na telefonie

Aplikacja na iPhone'a i Androida wygląda i działa jak poczta w przeglądarce: lista folderu z grupowaniem w rozmowy, przy kilku skrzynkach wspólna lista „Wszystkie skrzynki” z wyszukiwaniem i nazwą skrzynki w wierszu, szukanie z warunkami, foldery z licznikami i podfolderami, które da się zakładać, zmieniać i usuwać, czytanie z ukrytymi obrazami z internetu (od zaufanych nadawców widocznymi od razu) i zwiniętą historią, ostrzeżenia o linkach udających inny adres, przechodzenie po rozmowie, szczegóły wiadomości z oceną nadawcy, odpowiedź, przekazanie, gwiazdka, archiwizowanie, przeniesienie, usunięcie, wypisanie z newslettera, odpowiedź na zaproszenie na spotkanie, pisanie z wyborem skrzynki w polu „Od” (w nowej wiadomości i zapisanej wersji roboczej), podpowiedziami adresów, UDW i szablonami (własnymi i firmowymi), wersje robocze na serwerze poczty, załączniki z miniaturami, widok „Załączniki” z plikami z otwartej skrzynki albo ze wszystkich skrzynek, widok „Newslettery” z wypisywaniem z jednej albo kilku list naraz i porządkami w ich wiadomościach, kilka skrzynek (dodawanie, zmiana nazwy nadawcy i zwykłego podpisu, wstawienie podpisu firmowego, odłączanie) i wybór motywu. Przytrzymanie wiersza włącza zaznaczanie: kilka wiadomości naraz archiwizujesz, przenosisz, oznaczasz albo usuwasz, a przeniesienie cofasz przyciskiem w komunikacie. Po „Wyślij” jest kilka sekund na „Cofnij”; przez ten czas wiadomość leży w wersjach roboczych na serwerze poczty, a wyjście z aplikacji wysyła ją od razu. Poczta zostaje tylko w pamięci aplikacji i znika po wylogowaniu. Budowanie na symulatorze i emulatorze oraz zasady opisuje [`docs/agents/mobile.md`](docs/agents/mobile.md).

## Uprawnienia, role i dostęp

AvenMail deklaruje uprawnienia w `packages/contracts/src/permissions.ts` (`definePermissions("avenmail", ...)`):

- `avenmail.mail.read`: odczyt i porządkowanie folderów, odczyt wiadomości oraz zarządzanie flagami, przenoszeniem i usuwaniem wiadomości w podłączonych skrzynkach,
- `avenmail.mail.send`: wysyłanie wiadomości e-mail przez SMTP z podłączonych skrzynek oraz własna nazwa nadawcy i podpis,
- `avenmail.mailboxes.manage`: dodawanie, testowanie połączenia i odłączanie skrzynek pocztowych,
- `avenmail.templates.manage`: zmienianie szablonów firmowych i podpisu firmowego, tylko w zakresie całej firmy,
- `avenmail.mailboxes.read`: podgląd ustawień skrzynek firmy, bez haseł i wiadomości. Działa tylko w trybie wsparcia.

Gotowe role (`AVENMAIL_ROLE_TEMPLATES`):

- **Użytkownik AvenMail** (`avenmail.user`): `avenmail.mail.read`, `avenmail.mail.send`,
- **Administrator AvenMail** (`avenmail.admin`): `avenmail.mail.read`, `avenmail.mail.send`, `avenmail.mailboxes.manage`, `avenmail.templates.manage`.

Aby korzystać z AvenMail, firma potrzebuje aktywnego dostępu do produktu (`Entitlement`), konto pracownika włączonej aplikacji (`AppAccess`), a osoba odpowiedniej roli (Owner firmy ma pełny dostęp po włączeniu `Entitlement`). Brak produktu w migawce Core daje `403 PRODUCT_ACCESS_REQUIRED`, a brak konkretnego uprawnienia `403 PERMISSION_DENIED`.

### Tryb wsparcia

Owner może w Portalu dać Monorise czasowy dostęp do AvenMail (ADR-0119). Operator widzi wtedy tylko ustawienia skrzynek firmy: właściciela, adres, login i serwery. Nigdy nie widzi folderów, wiadomości ani haseł, niczego nie zmienia, a każde obejrzenie trafia do dziennika firmy. Szczegóły: [`docs/agents/support-mode.md`](docs/agents/support-mode.md).

### Konfiguracja lokalna w MonoriseCore

Po `pnpm oauth:seed` i uruchomieniu MonoriseCore oraz `pnpm permissions:register` w AvenMail:

```bash
# W MonoriseCore: przyznaj firmie dostęp do produktu avenmail
pnpm entitlement:grant -- --organization acme.test --product avenmail
```

Następnie w Core API (`http://localhost:3200/core/v1`, z tokenem Ownera firmy) włącz aplikację osobie (`POST /core/v1/app-access` z `{ "accountId": "<uuid>", "product": "avenmail" }`), sprawdź role (`GET /core/v1/roles?product=avenmail`) i przypisz rolę (`POST /core/v1/role-assignments`).

### Kanał zdarzeń Core, powiadomienia i baza danych

- **Kanał zdarzeń Core (ADR-0100):** `apps/web/src/instrumentation.ts` uruchamia odpytywanie `GET /core/v1/products/avenmail/events` (`AVEN_EVENT_FEED_INTERVAL_MS`, domyślnie `5000` ms, `0` wyłącza). Zdarzenie `organization.permissions.changed` natychmiast unieważnia pamięć podręczną uprawnień dla wskazanej firmy i konta, a `organization.account.deactivated` dodatkowo usuwa sesje BFF tego konta z bazy.
- **Eksport i usuwanie danych (ADR-0120):** na zlecenie Core AvenMail oddaje listę skrzynek firmy bez haseł, usuwa skrzynki i sesje osoby, a 30 dni po końcu umowy wszystko o firmie. Wiadomości zostają na serwerze poczty ([szczegóły](docs/agents/data-requests.md)).
- **Alerty skrzynek (ADR-0048):** gdy serwer wykryje odrzucone logowanie do podłączonej skrzynki (`MAIL_AUTH_FAILED`), zleca best-effort powiadomienie e-mail w Core (`avenmail.alerts`) z linkiem do tej skrzynki i deterministycznym `Idempotency-Key`.
- **Baza danych:** PostgreSQL na porcie `5434` (kontener `aven-mail-database`). Serwer łączy się rolą `aven_mail_app`, którą obowiązuje wymuszone RLS na `mail_accounts` (skrzynkę widzi tylko jej właściciel w swojej firmie, ADR-0037). Baza zawiera także tabele techniczne (`auth.sessions`, `public.event_feed_cursors`, `public.processed_events`, `public.person_removals`, `public.company_removals`).

## Polecenia i kontrole

```bash
pnpm install && pnpm setup:env && pnpm db:up && pnpm db:migrate
pnpm permissions:register                  # rejestracja manifestu uprawnień i gotowych ról w MonoriseCore
pnpm openapi                               # generuje openapi/avenmail-api.json z kodu
pnpm openapi:check                         # sprawdza aktualność openapi/avenmail-api.json
AVEN_TEST_IMAP_HOST=127.0.0.1 pnpm check   # formatowanie, wersje, OpenAPI, lint, typy, testy i build (wymaga bazy i GreenMail)
AVEN_TEST_IMAP_HOST=127.0.0.1 pnpm test    # testy silnika i API na GreenMail
```

## Kontener dla serwerów

Aplikacja działa na serwerach jako obraz kontenera (ADR-0125). Workflow `Containers` buduje go wspólnym przepisem z [Monorise-Team/.github](https://github.com/Monorise-Team/.github/tree/main/containers) i uruchamia z pustą bazą oraz atrapą Core. Ustawienia próby są w `apps/web/container.json`.

- Obraz nie zawiera adresów ani sekretów: serwer bierze je ze zmiennych środowiskowych. Nazwę, pod którą działa aplikacja, poznaje z `AVEN_MAIL_URL`.
- Wymagane ustawienia wymienia `apps/web/src/server/required-settings.ts`. Gdy na serwerze któregoś brakuje, `/api/v1/health` zwraca błąd, a jego nazwa jest w logach. Nowe wymagane ustawienie dopisz tam i do `container.json`.
- Obraz `tools` służy do migracji (`pnpm --filter "./packages/db" run migrate:deploy`) i rejestracji uprawnień (`pnpm --filter "./apps/web" run permissions:register`).
- Na serwery testowe kod wchodzi tylko z gałęzi `preview` (ADR-0097): przy pull requeście wydania albo po `gh workflow run deploy-preview.yml`. Kroki opisuje [README organizacji](https://github.com/Monorise-Team/.github#wdrożenia-na-serwery-testowe).

## Wersje

Jedna wersja wszystkich części (ADR-0087): Release Please liczy ją z commitów i wpisuje do `package.json` każdej części i do `Cargo.toml`; Tauri i Expo czytają ją z `package.json`, a numer kompilacji na telefony jest z niej wyliczany. `pnpm check:versions` odrzuca każdą rozbieżność.

Wspólne biblioteki `@monorise-team/*` mają w AvenMail zawsze jedną, dokładną wersję. Aktualizacja: Renovate (pull request co tydzień) albo ręcznie `pnpm shared:update` (`latest`, `dev` albo numer wersji).

Szczegóły techniczne dla agentów i programistów: [`docs/agents/architecture.md`](docs/agents/architecture.md), [`docs/agents/database.md`](docs/agents/database.md), [`docs/agents/data-requests.md`](docs/agents/data-requests.md), [`docs/agents/api.md`](docs/agents/api.md), [`docs/agents/mobile.md`](docs/agents/mobile.md). Zasady pracy: [CONTRIBUTING.md organizacji](https://github.com/Monorise-Team/.github/blob/main/CONTRIBUTING.md).
