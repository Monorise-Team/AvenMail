import {
  AuthError,
  createAppSession,
  createAppSignIn,
  OAuthError,
  SignInCancelledError,
  type SignInProvider,
  type TokenStore,
} from "@monorise-team/auth/app";
import { invoke } from "@tauri-apps/api/core";
import { fetch as tauriFetch } from "@tauri-apps/plugin-http";
import { openUrl } from "@tauri-apps/plugin-opener";

const CORE_AUTH = import.meta.env.VITE_CORE_AUTH_URL ?? "http://localhost:3100";
/** Serwer AvenMail; jego adres to zarazem identyfikator API w Core. */
export const API = import.meta.env.VITE_AVEN_API ?? "http://aven.localhost:3000";
export const CORE_API = import.meta.env.VITE_CORE_API_URL ?? "http://localhost:3200";

/** Zapytania do Core idą przez Tauri, więc nie blokuje ich CORS okna. */
export const coreFetch = tauriFetch as typeof fetch;

const signInWith = (redirectUri: string): SignInProvider =>
  createAppSignIn({
    issuer: CORE_AUTH,
    clientId: "avenmail-desktop",
    redirectUri,
    resources: [API, CORE_API],
    fetch: coreFetch,
    platform: {
      async openSignIn(url) {
        await openUrl(url);
        const target = await invoke<string | null>("oauth_wait");
        return target === null ? null : new URL(target, redirectUri).toString();
      },
      randomBytes: (size) => crypto.getRandomValues(new Uint8Array(size)),
      sha256: async (data) => new Uint8Array(await crypto.subtle.digest("SHA-256", new Uint8Array(data))),
    },
  });

/**
 * Logowanie kontem Monorise na komputerze (RFC 8252): ekran logowania Core w przeglądarce systemowej i powrót
 * na 127.0.0.1, gdzie powłoka Tauri czeka na kod. Port jest inny przy każdym logowaniu.
 */
const desktopSignIn: SignInProvider = {
  ...signInWith("http://127.0.0.1/oauth/callback"),
  async signIn() {
    const port = await invoke<number>("oauth_listen");
    return signInWith(`http://127.0.0.1:${port}/oauth/callback`).signIn();
  },
};

/** Token odświeżania w systemowym sejfie (Keychain, Credential Manager, Secret Service). */
const keychain: TokenStore = {
  read: () => invoke<string | null>("tokens_get"),
  async write(refreshToken) {
    if (refreshToken) await invoke("tokens_set", { value: refreshToken });
    else await invoke("tokens_delete");
  },
};

/** Sesja aplikacji: osobne tokeny dla API AvenMail i dla Core API. */
export const session = createAppSession(desktopSignIn, keychain);

/**
 * Logowanie z ekranu startowego; zwraca komunikat dla osoby albo `null`, gdy nie ma czego wyjaśniać. `cancelled`
 * kończy czekanie na powrót z przeglądarki.
 */
export async function signIn(cancelled: AbortSignal): Promise<string | null> {
  const cancel = () => void invoke("oauth_cancel");
  cancelled.addEventListener("abort", cancel);
  try {
    await session.signIn();
    return null;
  } catch (error) {
    if (error instanceof SignInCancelledError) return null;
    if (error instanceof AuthError) return error.message;
    if (error instanceof OAuthError) return "Nie udało się zalogować. Spróbuj ponownie.";
    return "Brak połączenia z Monorise. Sprawdź internet i spróbuj ponownie.";
  } finally {
    cancelled.removeEventListener("abort", cancel);
  }
}
