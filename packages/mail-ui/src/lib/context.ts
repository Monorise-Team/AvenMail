"use client";

import type { AvenClient } from "@aven/client";
import { createContext, use } from "react";

export type Platform = "web" | "desktop";

export interface MailContextValue {
  client: AvenClient;
  platform: Platform;
  /**
   * Logowanie kontem Monorise poza przeglądarką (aplikacja na komputer): przeglądarka systemowa i powrót
   * do aplikacji, token w systemowym sejfie. Zwraca komunikat dla osoby po nieudanym logowaniu albo `null`, także
   * gdy osoba je przerwała. `cancelled` to „Anuluj” w aplikacji. W przeglądarce go nie ma, bo logowanie prowadzi serwer (BFF).
   */
  signIn?: (cancelled: AbortSignal) => Promise<string | null>;
  /** Wylogowanie poza przeglądarką: czyści sejf i unieważnia token w Core. */
  signOut?: () => Promise<void>;
  /**
   * Zapis pobranego pliku na urządzeniu. Zwraca nazwę zapisanego pliku w folderze „Pobrane” albo `null`, gdy
   * pobieranie pokazuje sama przeglądarka.
   */
  saveFile: (name: string, data: ArrayBuffer) => Promise<string | null>;
}

export const MailContext = createContext<MailContextValue | null>(null);

export function useMailClient(): MailContextValue {
  const value = use(MailContext);
  if (!value) throw new Error("useMailClient poza <MailApp>");
  return value;
}
