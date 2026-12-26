-- Eksport danych firmy, usunięcie danych osoby i usunięcie firmy (K-26, ADR-0120).
--
-- Jedyne dane firm i osób w AvenMail to podłączone skrzynki i sesje. Żadnych nie trzeba przechowywać z mocy prawa, więc
-- usunięcie osoby kasuje jej skrzynki od razu: wystarcza na to polityka owner_isolation, bo skrzynka należy do jednej
-- osoby w jednej firmie. Eksport i usunięcie firmy obejmują skrzynki wszystkich osób, dlatego mają własne polityki.

-- ── Zlecenia i znacznik usuniętej firmy ───────────────────────────────────────────────────────────
-- Tylko identyfikatory i daty (osoba w Core nie ma już wtedy danych), dlatego bez RLS, jak "processed_events". Proces
-- w tle czyta zlecenia wszystkich firm. Dawne konto osoby zatrzymuje zapis skrzynki, który trwał w chwili usuwania.
CREATE TABLE "public"."person_removals" (
    "request_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "account_id" UUID,
    "confirmed_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "person_removals_pkey" PRIMARY KEY ("request_id")
);

-- CreateIndex
CREATE UNIQUE INDEX "person_removals_organization_id_employee_id_key" ON "public"."person_removals"("organization_id", "employee_id");

-- Zostaje na stałe, żeby spóźniony zapis nie odtworzył danych firmy.
CREATE TABLE "public"."company_removals" (
    "organization_id" UUID NOT NULL,
    "request_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "company_removals_pkey" PRIMARY KEY ("organization_id")
);

REVOKE ALL ON "public"."person_removals", "public"."company_removals" FROM aven_mail_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON "public"."person_removals" TO aven_mail_app;
GRANT SELECT, INSERT ON "public"."company_removals" TO aven_mail_app;

-- ── Usuwanie firmy (withCompanyRemoval w @aven/db) ────────────────────────────────────────────────
-- Samo ustawienie transakcji nie wystarcza, firma musi mieć wpis w "company_removals".
CREATE FUNCTION "public"."is_company_removal"("target_organization_id" uuid) RETURNS boolean
  LANGUAGE sql STABLE
  AS $$ SELECT COALESCE(
      current_setting('app.company_removal', true) = 'on'
      AND "target_organization_id" = "public"."current_organization_id"()
      AND EXISTS (
        SELECT 1 FROM "public"."company_removals" r WHERE r."organization_id" = "target_organization_id"
      ), false) $$;

-- Każda polityka zaczyna się od warunku firmy: baza łączy je przez OR i tylko wtedy używa indeksu po "organization_id".
CREATE POLICY company_removal_select ON "public"."mail_accounts" FOR SELECT
  USING (
    "organization_id" = "public"."current_organization_id"()
    AND current_setting('app.company_removal', true) = 'on'
    AND "public"."is_company_removal"("organization_id")
  );
CREATE POLICY company_removal_delete ON "public"."mail_accounts" FOR DELETE
  USING (
    "organization_id" = "public"."current_organization_id"()
    AND current_setting('app.company_removal', true) = 'on'
    AND "public"."is_company_removal"("organization_id")
  );

-- ── Eksport firmy (withCompanyExport w @aven/db, transakcja tylko do odczytu) ─────────────────────
CREATE POLICY company_export_select ON "public"."mail_accounts" FOR SELECT
  USING (
    "organization_id" = "public"."current_organization_id"()
    AND current_setting('app.company_export', true) = 'on'
  );

-- Zlecenia usunięcia danych osób nie mają RLS, więc pilnuje ich wyzwalacz.
CREATE FUNCTION "public"."guard_person_removal_delete"() RETURNS trigger
  LANGUAGE plpgsql
  AS $$
BEGIN
  IF NOT "public"."is_company_removal"(OLD."organization_id") THEN
    RAISE EXCEPTION 'Zlecenie usunięcia danych osoby znika tylko razem z firmą';
  END IF;
  RETURN OLD;
END;
$$;
CREATE TRIGGER "person_removals_delete_guard"
  BEFORE DELETE ON "public"."person_removals"
  FOR EACH ROW
  EXECUTE FUNCTION "public"."guard_person_removal_delete"();
