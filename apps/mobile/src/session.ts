import { createAppSession, createExpoSignIn, createSecureTokenStore } from "@monorise-team/mobile";
import { createQrScanner } from "@monorise-team/mobile/scanner";
import Constants from "expo-constants";
import pkg from "../package.json";

const extra = Constants.expoConfig?.extra as
  { apiUrl?: string; apiResource?: string; coreAuthUrl?: string; coreApiUrl?: string } | undefined;

/** Wersja aplikacji wysyłana w każdym żądaniu, żeby serwer mógł zatrzymać wersję z luką (ADR-0124). */
export const APP_VERSION = pkg.version;
export const API_URL = extra?.apiUrl ?? "http://127.0.0.1:3000";
export const CORE_API = extra?.coreApiUrl ?? "http://localhost:3200";

/** Sesja telefonu: logowanie kontem Monorise, osobne tokeny dla API AvenMail i dla Core API. */
export const session = createAppSession(
  createExpoSignIn({
    issuer: extra?.coreAuthUrl ?? "http://localhost:3100",
    clientId: "avenmail-mobile",
    scheme: "avenmail",
    resources: [extra?.apiResource ?? "http://aven.localhost:3000", CORE_API],
  }),
  createSecureTokenStore("avenmail.refresh-token"),
);

/** Skaner kodu QR z komputera (ADR-0126); `undefined` w telefonie bez skanera systemowego. */
export const scanQrCode = createQrScanner();
