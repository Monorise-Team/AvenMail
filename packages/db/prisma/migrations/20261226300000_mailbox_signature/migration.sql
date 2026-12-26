-- Podpis pod wiadomościami z tej skrzynki, z formatowaniem. Obejmują go dotychczasowe polityki RLS tabeli: znika
-- ze skrzynką, a całą firmę czyta tylko eksport danych (K-26). Tryb wsparcia go nie pokazuje (ADR-0119).
ALTER TABLE "public"."mail_accounts" ADD COLUMN "signature_html" TEXT;
