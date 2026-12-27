# Eksport i usuwanie danych (K-26, ADR-0120)

Core zleca, a AvenMail wykonuje i potwierdza trzy rzeczy: usunięcie danych osoby, eksport danych firmy i usunięcie firmy po końcu umowy. AvenMail ma o firmach i osobach podłączone skrzynki (`mail_accounts`), szablony (`mail_templates`), podpis firmowy (`company_signatures`), zaufanych nadawców (`trusted_senders`) i sesje (`auth.sessions`). Wiadomości leżą na serwerze poczty firmy, więc żadne zlecenie ich nie dotyka.

Przykład: Acme usuwa w Core dane Jana. AvenMail od razu kasuje jego skrzynki razem z zaszyfrowanym hasłem, jego osobiste szablony, listę zaufanych nadawców i sesje. Skrzynki Anny i szablony firmowe zostają, a listy Jana nadal są na serwerze poczty Acme.

## Przebieg

| Zlecenie                     | Zdarzenie z Core                       | Co robi AvenMail                                                                                              | Moduł w `apps/web/src/server/` |
| ---------------------------- | -------------------------------------- | ------------------------------------------------------------------------------------------------------------- | ------------------------------ |
| Usunięcie danych osoby       | `organization.employee.anonymized`     | usuwa dane w transakcji odbioru zdarzenia i zapisuje zlecenie w `person_removals`, pętla potwierdza je w Core | `person-removals.ts`           |
| Eksport danych firmy         | `organization.data_export.requested`   | budzi pętlę, która odbiera część z Core, pakuje dane, wysyła archiwum i potwierdza część                      | `data-exports.ts`              |
| Usunięcie firmy po 30 dniach | `organization.data_deletion.requested` | budzi pętlę, która odbiera zlecenie, usuwa wszystko o firmie i potwierdza                                     | `data-deletions.ts`            |

- Pętle pochodzą z `@monorise-team/sdk` (`createPersonRemovals`, `createDataExports`, `createDataDeletions`) i ruszają w `src/instrumentation.ts`. Bez zdarzenia sprawdzają zlecenia co `AVEN_PERSON_REMOVALS_INTERVAL_MS` (domyślnie 15 s), `AVEN_DATA_EXPORTS_INTERVAL_MS` i `AVEN_DATA_DELETIONS_INTERVAL_MS` (domyślnie 5 minut); `0` wyłącza.
- Zakres `core:data_requests.write` ma osobny token (`getDataRequestsCoreClient`).
- Po błędzie zlecenie wraca. W logu jest tylko jego numer i opis błędu.

## Co znika, a co zostaje

- Danych osoby nie trzeba przechowywać z mocy prawa, więc znikają od razu w całości (`retention: null`). Szablon firmowy nie ma zapisanego autora, więc zostaje bez zmian.
- Po usunięciu firmy zostają: `company_removals` (identyfikator firmy, numer zlecenia, data), `event_feed_cursors` i `processed_events` (bez firmy i osoby).

## Zawartość eksportu

Tabele w CSV i JSON:

- `skrzynki`: właściciel, adres, nazwa nadawcy, podpis, login, serwery IMAP i SMTP oraz daty. **Hasła w niej nie ma, także zaszyfrowanego**, a odczyt pomija tę kolumnę (`omit`),
- `szablony`: nazwa, temat i treść, a przy osobistym także właściciel,
- `podpis-firmowy`: wzór podpisu firmy,
- `zaufani-nadawcy`: osoba i adres, od którego zawsze pokazuje obrazy.

Imiona i nazwiska pochodzą z katalogu Core. Gdy firma nie ma już dostępu do AvenMail, zostają same identyfikatory kont, które łączą się z częścią Core.

## Zasady

- **Zapis nowych danych osoby** sprawdza w swojej transakcji `isActorRemoved` z `@aven/db`. Uprawnienie sprawdzamy przed połączeniem z serwerem poczty, a to trwa. Bez tej blokady skrzynka podłączana w chwili usuwania zostałaby w bazie razem z hasłem.
- **Osoba:** usuwanie działa w zakresie jej firmy i konta (`applyPersonRemovalScope`), więc wystarcza polityka `owner_isolation`.
- **Eksport:** wiersze całej firmy czytają `readCompanyRows` i `readCompanyMailboxes` (`company-mailboxes.ts`) przez `withCompanyRead`, w transakcji tylko do odczytu, stronami po 500 wierszy (polityka `company_read_select`). Skrzynki czyta tak samo [tryb wsparcia](support-mode.md).
- **Firma:** `markCompanyRemoved` czeka na trwające zapisy i wpisuje firmę do `company_removals`, a potem `withCompanyRemoval` usuwa wiersze tabela po tabeli. RLS pozwala w tym trybie tylko czytać i usuwać wiersze jednej, oznaczonej firmy. Zlecenia osób znikają tylko razem z firmą, czego pilnuje wyzwalacz.
- **Nowa tabela z danymi firmy albo osoby:** dopisz ją do `collectCompanyData` i `EXPORTED_MODELS` albo do `NOT_EXPORTED_MODELS` z powodem, do `DELETE_BY_MODEL` albo do `KEPT_MODELS` z powodem i do `removePersonInTx`, jeśli ma dane osoby. W migracji dodaj polityki `company_removal_select`, `company_removal_delete` i `company_read_select`.
- **Każda polityka zezwalająca zaczyna się od `organization_id = current_organization_id()`**, bo inaczej baza przestaje używać indeksów firmy. Pilnuje tego `packages/db/test/rls-indexes.test.ts`.

Testy: `apps/web/test/data-requests-db.test.ts` (PostgreSQL i atrapa Core).
