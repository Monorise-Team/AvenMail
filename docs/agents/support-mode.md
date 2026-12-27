# Tryb wsparcia (K-24, ADR-0119)

Operator Monorise za zgodą Ownera ogląda ustawienia skrzynek firmy, tylko do odczytu i do końca zgody. Przykład: Anna z Acme zgłasza, że Janowi nie działa poczta, i daje dostęp na 48 godzin. Operator otwiera AvenMail Acme i widzi, że skrzynka Jana ma zły port serwera SMTP, a Acme ma w dzienniku wpis, co obejrzał.

**Operator nigdy nie widzi folderów, wiadomości ani haseł**, a AvenMail nie łączy się dla niego z serwerem poczty. To najostrzejsza zasada tego trybu: lista skrzynek wystarcza, żeby znaleźć błąd w ustawieniach.

Logowania, blokady zapisu i dziennika pilnuje opcja `support` w `createWebAuth` (`apps/web/src/server/auth.ts`). Opisuje je README paczki `@monorise-team/auth`.

## Kto to jest

- `requireUser` zwraca wtedy `caller.support` (`{ grantId, operatorId, expiresAt }`) i `caller.readOnly = true`.
- `accountId` i `employeeId` to identyfikator wejścia, a nie osoba z firmy. Nie zapisuj ich i nie szukaj po nich w katalogu.
- Core API nie przyjmuje tokenu operatora. Dane z Core pobieraj klientem maszynowym (`getMachineCoreClient`), tak jak `getSupportProfile` w `core.ts`.
- Tryb działa tylko w przeglądarce. Token operatora w nagłówku `Authorization` jest zawsze odrzucany, więc aplikacje na komputer i telefon go nie znają.

## Co widzi

- Jedno uprawnienie z `support: true` w `packages/contracts/src/permissions.ts`: `avenmail.mailboxes.read`. `mail.read`, `mail.send` i `mailboxes.manage` nigdy go nie dostają.
- Tylko trasy z `SUPPORT_ROUTES` w `routes.ts`: `GET /api/v1/me` i `GET /api/v1/support/mailboxes`. Druga działa wyłącznie z `caller.support`, więc Owner ani osoba z tym uprawnieniem w roli nie zobaczy przez nią cudzych skrzynek.
- Skrzynka ma właściciela, adres, nazwę nadawcy, login, serwery IMAP i SMTP oraz daty. Podpisu osoby nie ma (`toMailboxSettings` zamiast `toAccount`), bo nie pomaga znaleźć błędu. Z tego samego powodu operator nie widzi szablonów, podpisu firmowego ani zaufanych nadawców (ADR-0129). Bez właściciela zostaje konto, którego Core nie podaje już w katalogu.
- Listę czyta `readCompanyMailboxes` (`company-mailboxes.ts`), ta sama co w eksporcie danych. Działa przez `withCompanyRead`: transakcja tylko do odczytu, jedna firma, kolumna z hasłem pominięta w zapytaniu.

## Dziennik firmy

`recordSupportView` (`support-journal.ts`) zapisuje w Core `avenmail.support.viewed` z nazwą widoku, zanim serwer odda dane. Bez wpisu nie ma danych (503). Zakres `core:audit.write` ma osobny token.

## Nowa trasa

- Każda nowa trasa jest dla operatora zamknięta (403), dopóki nie dopiszesz jej do `SUPPORT_ROUTES`. Nie dopisuj niczego, co pokazuje pocztę, hasła, pliki albo łączy się z serwerem poczty.
- `summary` trasy jest nazwą widoku w dzienniku firmy.
- `support-mode-db.test.ts` sprawdza listę tras, brak hasła w odpowiedzi, zakres jednej firmy i brak wywołań silnika poczty.

## Ekran

`GET /api/v1/me` zwraca `support.expiresAt`, a `MailApp` pokazuje wtedy `SupportView` z `packages/mail-ui` zamiast poczty: pasek `SupportBanner`, listę skrzynek z wyszukiwaniem, „Ustawienia” tylko z sekcją „Wygląd” i „Wyloguj”. Przełącznika aplikacji i „Przełącz konto” nie ma, a pole `apps` jest puste.

Co minutę i po powrocie do okna aplikacja sprawdza sesję. Po jej końcu operator widzi „Tryb wsparcia się skończył” zamiast ekranu logowania.

## Ograniczenie

Operator nie sprawdzi z AvenMail, czy serwer poczty odpowiada, bo do tego trzeba hasła osoby. Prosi wtedy osobę z firmy o ponowne podłączenie skrzynki.
