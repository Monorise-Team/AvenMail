-- Szablony, podpis firmowy i zaufani nadawcy (ADR-0129). To teksty i adresy wpisane przez osobę albo firmę; treści,
-- tematów ani adresów z poczty baza nadal nie przechowuje.

-- CreateTable
CREATE TABLE "public"."mail_templates" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "user_id" UUID,
    "name" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "content_html" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "mail_templates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."company_signatures" (
    "organization_id" UUID NOT NULL,
    "content_html" TEXT NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "company_signatures_pkey" PRIMARY KEY ("organization_id")
);

-- CreateTable
CREATE TABLE "public"."trusted_senders" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "address" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "trusted_senders_pkey" PRIMARY KEY ("id"),
    -- Bez tego ten sam nadawca mógłby być na liście dwa razy
    CONSTRAINT "trusted_senders_address_lowercase" CHECK ("address" = lower("address"))
);

-- CreateIndex
CREATE INDEX "mail_templates_organization_id_user_id_idx" ON "public"."mail_templates"("organization_id", "user_id");

-- CreateIndex
CREATE UNIQUE INDEX "trusted_senders_organization_id_user_id_address_key" ON "public"."trusted_senders"("organization_id", "user_id", "address");

-- Każda polityka zaczyna się od warunku firmy: baza łączy je przez OR i tylko wtedy używa indeksu po "organization_id".

-- ── Szablony: osobiste widzi i zmienia tylko autor, firmowe (bez "user_id") widzi cała firma ───────
ALTER TABLE "public"."mail_templates" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."mail_templates" FORCE ROW LEVEL SECURITY;
CREATE POLICY owner_isolation ON "public"."mail_templates"
  USING (
    "organization_id" = "public"."current_organization_id"()
    AND "user_id" = "public"."current_app_user_id"()
  )
  WITH CHECK (
    "organization_id" = "public"."current_organization_id"()
    AND "user_id" = "public"."current_app_user_id"()
  );
CREATE POLICY company_select ON "public"."mail_templates" FOR SELECT
  USING (
    "organization_id" = "public"."current_organization_id"()
    AND "user_id" IS NULL
  );

-- Firmowe zmienia tylko transakcja withCompanyWrite z @aven/db, którą serwer otwiera po sprawdzeniu uprawnienia
-- avenmail.templates.manage. Błąd w trasie szablonów osobistych nie ruszy więc szablonu całej firmy.
CREATE POLICY company_write ON "public"."mail_templates"
  USING (
    "organization_id" = "public"."current_organization_id"()
    AND "user_id" IS NULL
    AND current_setting('app.company_write', true) = 'on'
  )
  WITH CHECK (
    "organization_id" = "public"."current_organization_id"()
    AND "user_id" IS NULL
    AND current_setting('app.company_write', true) = 'on'
  );

-- ── Podpis firmowy: widzi go cała firma, zmienia ta sama transakcja co firmowe szablony ─────────────
ALTER TABLE "public"."company_signatures" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."company_signatures" FORCE ROW LEVEL SECURITY;
CREATE POLICY company_select ON "public"."company_signatures" FOR SELECT
  USING ("organization_id" = "public"."current_organization_id"());
CREATE POLICY company_write ON "public"."company_signatures"
  USING (
    "organization_id" = "public"."current_organization_id"()
    AND current_setting('app.company_write', true) = 'on'
  )
  WITH CHECK (
    "organization_id" = "public"."current_organization_id"()
    AND current_setting('app.company_write', true) = 'on'
  );

-- ── Zaufani nadawcy: prywatna lista osoby ───────────────────────────────────────────────────────────
ALTER TABLE "public"."trusted_senders" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."trusted_senders" FORCE ROW LEVEL SECURITY;
CREATE POLICY owner_isolation ON "public"."trusted_senders"
  USING (
    "organization_id" = "public"."current_organization_id"()
    AND "user_id" = "public"."current_app_user_id"()
  )
  WITH CHECK (
    "organization_id" = "public"."current_organization_id"()
    AND "user_id" = "public"."current_app_user_id"()
  );

-- ── Eksport firmy (withCompanyRead) i usuwanie firmy (withCompanyRemoval), jak przy skrzynkach ──────
-- Podpis firmowy czyta w eksporcie zwykła polityka company_select.
CREATE POLICY company_read_select ON "public"."mail_templates" FOR SELECT
  USING (
    "organization_id" = "public"."current_organization_id"()
    AND current_setting('app.company_read', true) = 'on'
  );
CREATE POLICY company_read_select ON "public"."trusted_senders" FOR SELECT
  USING (
    "organization_id" = "public"."current_organization_id"()
    AND current_setting('app.company_read', true) = 'on'
  );

CREATE POLICY company_removal_select ON "public"."mail_templates" FOR SELECT
  USING (
    "organization_id" = "public"."current_organization_id"()
    AND current_setting('app.company_removal', true) = 'on'
    AND "public"."is_company_removal"("organization_id")
  );
CREATE POLICY company_removal_delete ON "public"."mail_templates" FOR DELETE
  USING (
    "organization_id" = "public"."current_organization_id"()
    AND current_setting('app.company_removal', true) = 'on'
    AND "public"."is_company_removal"("organization_id")
  );
CREATE POLICY company_removal_select ON "public"."company_signatures" FOR SELECT
  USING (
    "organization_id" = "public"."current_organization_id"()
    AND current_setting('app.company_removal', true) = 'on'
    AND "public"."is_company_removal"("organization_id")
  );
CREATE POLICY company_removal_delete ON "public"."company_signatures" FOR DELETE
  USING (
    "organization_id" = "public"."current_organization_id"()
    AND current_setting('app.company_removal', true) = 'on'
    AND "public"."is_company_removal"("organization_id")
  );
CREATE POLICY company_removal_select ON "public"."trusted_senders" FOR SELECT
  USING (
    "organization_id" = "public"."current_organization_id"()
    AND current_setting('app.company_removal', true) = 'on'
    AND "public"."is_company_removal"("organization_id")
  );
CREATE POLICY company_removal_delete ON "public"."trusted_senders" FOR DELETE
  USING (
    "organization_id" = "public"."current_organization_id"()
    AND current_setting('app.company_removal', true) = 'on'
    AND "public"."is_company_removal"("organization_id")
  );
