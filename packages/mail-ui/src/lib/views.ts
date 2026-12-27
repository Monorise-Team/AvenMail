import { useSyncExternalStore } from "react";

/** Fragmenty adresu widoków. Pusty albo nieznany fragment otwiera pocztę (w trybie wsparcia: listę skrzynek). */
export const VIEW_HASHES = {
  mail: "#poczta",
  files: "#zalaczniki",
  newsletters: "#newslettery",
  settings: "#ustawienia",
} as const;

export type AppView = keyof typeof VIEW_HASHES;

export type SettingsSection = "appearance" | "mail" | "templates" | "shortcuts" | "mailboxes";

export interface SettingsSectionDefinition {
  id: SettingsSection;
  label: string;
  /** Kogo dotyczy zmiana. */
  description: string;
  href: string;
}

export const APPEARANCE_SECTION: SettingsSectionDefinition = {
  id: "appearance",
  label: "Wygląd",
  description: "Tylko dla Ciebie, na tym urządzeniu. Zmiany działają od razu.",
  href: "#ustawienia/wyglad",
};

export const MAIL_SECTION: SettingsSectionDefinition = {
  id: "mail",
  label: "Poczta",
  description: "Tylko dla Ciebie, na tym urządzeniu. Zmiany działają od razu.",
  href: "#ustawienia/poczta",
};

export const TEMPLATES_SECTION: SettingsSectionDefinition = {
  id: "templates",
  label: "Szablony",
  description: "Szablony i podpis firmowy działają też w AvenMail na telefonie i komputerze.",
  href: "#ustawienia/szablony",
};

export const SHORTCUTS_SECTION: SettingsSectionDefinition = {
  id: "shortcuts",
  label: "Skróty",
  description: "Tylko dla Ciebie, na tym urządzeniu. Zmiany działają od razu.",
  href: "#ustawienia/skroty",
};

export const MAILBOXES_SECTION: SettingsSectionDefinition = {
  id: "mailboxes",
  label: "Skrzynki",
  description: "Tylko dla Ciebie. Skrzynki działają też w AvenMail na telefonie i komputerze.",
  href: "#ustawienia/skrzynki",
};

export function parseView(hash: string): AppView {
  const normalized = hash.trim().toLowerCase();
  if (normalized === VIEW_HASHES.files) return "files";
  if (normalized === VIEW_HASHES.newsletters) return "newsletters";
  return normalized === VIEW_HASHES.settings || normalized.startsWith(`${VIEW_HASHES.settings}/`) ? "settings" : "mail";
}

/** Sekcja z fragmentu adresu. Nieznana albo niewidoczna dla osoby wraca do pierwszej, czyli „Wygląd”. */
export function parseSettingsSection(
  hash: string,
  sections: readonly SettingsSectionDefinition[],
): SettingsSectionDefinition {
  const normalized = hash.trim().toLowerCase();
  return sections.find((section) => section.href === normalized) ?? sections[0] ?? APPEARANCE_SECTION;
}

function subscribe(onChange: () => void): () => void {
  window.addEventListener("hashchange", onChange);
  window.addEventListener("popstate", onChange);
  return () => {
    window.removeEventListener("hashchange", onChange);
    window.removeEventListener("popstate", onChange);
  };
}

/** Bieżący fragment adresu; zmienia się po kliknięciu linku, skrócie i cofnięciu w przeglądarce. */
export function useHash(): string {
  return useSyncExternalStore(
    subscribe,
    () => window.location.hash,
    () => "",
  );
}

export function openHash(hash: string): void {
  if (window.location.hash !== hash) window.location.hash = hash;
}
