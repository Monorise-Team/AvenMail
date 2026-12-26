import type { Capabilities } from "@aven/client";
import type { MobileAppearance } from "@monorise-team/mobile/ui";
import type { Me as CoreMe } from "@monorise-team/sdk";
import { createContext, useContext } from "react";
import type { MailPreferences } from "./preferences";

/** Wspólny stan zalogowanej aplikacji; żyje tylko w pamięci i znika przy wylogowaniu (ADR-0124). */
export interface AppState {
  /** Osoba i firma z Core; `null`, gdy Core chwilowo nie odpowiada. */
  readonly me: CoreMe | null;
  readonly capabilities: Capabilities;
  /** Wybrana skrzynka; `null` to pierwsza z listy. */
  readonly accountId: string | null;
  /** Ścieżka otwartego folderu, np. `INBOX`. */
  readonly folder: string;
  /** Otwiera skrzynkę od Odebranych; `null` wybiera pierwszą z listy. */
  readonly openAccount: (accountId: string | null) => void;
  /** Otwiera wspólną listę Odebranych wszystkich skrzynek. */
  readonly openAllMailboxes: () => void;
  readonly openFolder: (folder: string | ((open: string) => string)) => void;
  readonly appearance: MobileAppearance;
  readonly changeAppearance: (appearance: MobileAppearance) => void;
  readonly preferences: MailPreferences;
  readonly changePreferences: (change: Partial<MailPreferences>) => void;
  readonly signOut: () => Promise<void>;
}

export const AppStateContext = createContext<AppState | null>(null);

export function useAppState(): AppState {
  const state = useContext(AppStateContext);
  if (!state) throw new Error("Brak <AppStateContext> nad tym ekranem.");
  return state;
}
