import { invoke } from "@tauri-apps/api/core";

/** Zapisuje pobrany załącznik w folderze „Pobrane” (komenda `save_download`) i zwraca nazwę zapisanego pliku. */
export const saveFile = (name: string, data: ArrayBuffer): Promise<string> =>
  invoke<string>("save_download", data, { headers: { "x-file-name": encodeURIComponent(name) } });
