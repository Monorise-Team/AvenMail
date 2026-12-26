"use client";

import { useEffect, useEffectEvent, useState } from "react";

/** Pobieranie przez przeglądarkę: plik trafia tam, gdzie osoba zapisuje inne pobrane pliki. */
export async function downloadInBrowser(name: string, data: ArrayBuffer): Promise<null> {
  // Typ zawsze ogólny, żeby cudzy plik (np. HTML) nie otworzył się na stronie AvenMail
  const url = URL.createObjectURL(new Blob([data], { type: "application/octet-stream" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return null;
}

/** Pliki z przeciągania albo ze schowka, bez folderów (tych nie da się wysłać). */
export function filesFrom(data: DataTransfer | null): File[] {
  return [...(data?.items ?? [])].flatMap((item) => {
    if (item.kind !== "file" || item.webkitGetAsEntry?.()?.isDirectory) return [];
    return item.getAsFile() ?? [];
  });
}

/**
 * Upuszczanie plików w dowolnym miejscu okna. Bez tego przeglądarka otworzyłaby upuszczony plik zamiast strony
 * i pisana wiadomość by przepadła. Z `enabled` równym `false` tylko chroni przed tym otwarciem, a plików nie bierze.
 * Zwraca, czy osoba właśnie trzyma pliki nad oknem.
 */
export function useFileDrop(onFiles: (files: File[]) => void, enabled = true): boolean {
  const [dragging, setDragging] = useState(false);
  const drop = useEffectEvent((files: File[]) => {
    if (enabled) onFiles(files);
  });
  useEffect(() => {
    const listeners = new AbortController();
    const listen = (type: "dragover" | "dragleave" | "drop", handler: (event: DragEvent) => void) =>
      window.addEventListener(type, handler, { signal: listeners.signal });
    listen("dragover", (event) => {
      if (!event.dataTransfer?.types.includes("Files")) return;
      event.preventDefault();
      setDragging(true);
    });
    listen("dragleave", (event) => {
      if (!event.relatedTarget) setDragging(false);
    });
    listen("drop", (event) => {
      if (!event.dataTransfer?.types.includes("Files")) return;
      event.preventDefault();
      setDragging(false);
      drop(filesFrom(event.dataTransfer));
    });
    return () => listeners.abort();
  }, []);
  return dragging && enabled;
}
