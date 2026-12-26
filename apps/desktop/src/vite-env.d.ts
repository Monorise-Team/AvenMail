/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Adres serwera AvenMail; lokalnie http://aven.localhost:3000. */
  readonly VITE_AVEN_API?: string;
  /** Serwer logowania MonoriseCore; lokalnie http://localhost:3100. */
  readonly VITE_CORE_AUTH_URL?: string;
  /** Core API (dane osoby i firmy); lokalnie http://localhost:3200. */
  readonly VITE_CORE_API_URL?: string;
}
