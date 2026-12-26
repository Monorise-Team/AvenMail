-- Tryb wsparcia (K-24, ADR-0119): operator Monorise za zgodą Ownera ogląda ustawienia skrzynek całej firmy. To ten sam
-- zakres co eksport danych firmy (K-26), więc zostaje jedna polityka z nazwą pasującą do obu (withCompanyRead w @aven/db,
-- transakcja tylko do odczytu).
DROP POLICY company_export_select ON "public"."mail_accounts";

CREATE POLICY company_read_select ON "public"."mail_accounts" FOR SELECT
  USING (
    "organization_id" = "public"."current_organization_id"()
    AND current_setting('app.company_read', true) = 'on'
  );
