import brandAssets from "@monorise-team/ui/icons/manifest.json";
import type { ExpoConfig } from "expo/config";
import pkg from "./package.json";

/**
 * Wersja aplikacji to wersja AvenMail z package.json (ADR-0087: jedna wersja wszystkich części). Numer
 * kompilacji dla App Store i Google Play wyliczamy z niej: 1.2.3 → 10203, więc zawsze rośnie razem z wersją.
 */
const [major = 0, minor = 0, patch = 0] = pkg.version.split(/[.-]/).map(Number);
// Android przyjmuje tylko numery od 1, a przed pierwszym wydaniem wersja to 0.0.0
const build = Math.max(1, major * 10_000 + minor * 100 + patch);

/**
 * Ikona aplikacji z MonoriseAssets przez `@monorise-team/ui` (zmienia się razem z wersją bibliotek): na iOS pełny
 * kwadrat z tłem motywu, na Androidzie adaptacyjna ikona z pierwszego planu i koloru tła.
 */
const appIcon = brandAssets.products.find((product) => product.slug === "avenmail")?.app;
if (!appIcon) throw new Error("Brak ikony aplikacji AvenMail w @monorise-team/ui/icons/manifest.json.");
// app.config.ts działa w Node, ale typy React Native nie znają `require.resolve`.
const nodeRequire = require as unknown as { resolve: (id: string) => string };
const brandFile = (path: string): string => nodeRequire.resolve(`@monorise-team/ui/icons/${path}`);

/** Ten sam napis dla skanera i zdjęć, bo iPhone ma jedną zgodę na aparat. */
const cameraPermission = "AvenMail używa aparatu do zdjęć w wiadomościach i do zeskanowania kodu QR przy logowaniu.";

const config: ExpoConfig = {
  name: "AvenMail",
  slug: "avenmail",
  scheme: "avenmail",
  version: pkg.version,
  orientation: "portrait",
  icon: brandFile(appIcon.png.icon),
  userInterfaceStyle: "automatic",
  ios: {
    bundleIdentifier: "studio.monorise.avenmail",
    buildNumber: String(build),
    supportsTablet: true,
  },
  plugins: [
    // Przezroczysty pasek systemu na dole Androida, z przyciskami w kolorze pasującym do trybu
    ["expo-navigation-bar", { enforceContrast: false }],
    // Aparat do zdjęć w wiadomościach i skanera przy logowaniu kodem QR (ADR-0126); mikrofonu aplikacja nie używa
    ["expo-camera", { cameraPermission, microphonePermission: false, recordAudioAndroid: false }],
    // Galerię pokazuje system, więc aplikacja widzi tylko wybrane zdjęcia
    [
      "expo-image-picker",
      {
        cameraPermission,
        microphonePermission: false,
        photosPermission: "AvenMail widzi tylko zdjęcia, które wybierzesz do wysłania.",
      },
    ],
  ],
  android: {
    package: "studio.monorise.avenmail",
    versionCode: build,
    adaptiveIcon: {
      foregroundImage: brandFile(appIcon.png.foreground),
      backgroundColor: appIcon.backgroundColor,
    },
  },
  extra: {
    /** Adres serwera AvenMail, z którym łączy się telefon (symulator iOS: 127.0.0.1). */
    apiUrl: process.env.EXPO_PUBLIC_AVEN_API ?? "http://127.0.0.1:3000",
    /** Identyfikator API AvenMail w Core (odbiorca tokenów); na produkcji równy adresowi API. */
    apiResource: process.env.EXPO_PUBLIC_AVEN_API_RESOURCE ?? "http://aven.localhost:3000",
    /** Serwer logowania MonoriseCore. */
    coreAuthUrl: process.env.EXPO_PUBLIC_CORE_AUTH_URL ?? "http://localhost:3100",
    /** Core API (dane osoby i firmy); na produkcji https://api.monorise.studio. */
    coreApiUrl: process.env.EXPO_PUBLIC_CORE_API_URL ?? "http://localhost:3200",
  },
};

export default config;
