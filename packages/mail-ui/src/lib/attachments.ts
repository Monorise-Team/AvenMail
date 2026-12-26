"use client";

import { isStored, limitConcurrency, previewType, type MailFile } from "@aven/client/display";
import { queryOptions, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";
import { useMailClient } from "./context.js";

/** Każde pobranie to osobne połączenie z serwerem poczty, a serwery wpuszczają ich najwyżej kilka naraz. */
const inTurn = limitConcurrency(3);

/** Tyle zostaje w pamięci pobrany plik, gdy nic go już nie pokazuje. */
const KEEP_MS = 2 * 60_000;

/** Zawartość pliku. Z urządzenia jest od razu, ze skrzynki pobiera się raz na miniaturę, podgląd i zapis. */
function useFileQuery(accountId: string) {
  const { client } = useMailClient();
  return (file: MailFile) =>
    queryOptions({
      queryKey: ["attachment", accountId, file.key],
      queryFn: ({ queryKey: [, account] }): Promise<ArrayBuffer> => {
        const { source } = file;
        if (!isStored(source)) return source.arrayBuffer();
        return inTurn(() => client.mail.attachment(account!, source.folder, source.uid, source.id));
      },
      staleTime: Infinity,
      gcTime: isStored(file.source) ? KEEP_MS : 0,
      retry: false,
    });
}

export function useFileContent(accountId: string, file: MailFile, enabled: boolean) {
  return useQuery({ ...useFileQuery(accountId)(file), enabled });
}

/** Funkcja, która daje bajty pliku do zapisania; korzysta z pliku pobranego już na miniaturę. */
export function useReadFile(accountId: string): (file: MailFile) => Promise<ArrayBuffer> {
  const queryClient = useQueryClient();
  const query = useFileQuery(accountId);
  return (file) => queryClient.fetchQuery(query(file));
}

/**
 * Wstawia zawartość pliku do `<img>` albo `<iframe>` pod tymczasowym adresem, który znika razem z elementem. Typ jest
 * zawsze z zamkniętej listy `previewType`, nigdy od nadawcy.
 */
export function useFileSource(file: MailFile, content: ArrayBuffer | undefined) {
  const type = previewType(file);
  return useCallback(
    (element: HTMLImageElement | HTMLIFrameElement | null) => {
      if (!element || !content || !type) return;
      const url = URL.createObjectURL(new Blob([content], { type }));
      // Czytnik PDF w przeglądarce otwiera się bez bocznej listy stron, która zabiera miejsce na treść
      element.src = type === "application/pdf" ? `${url}#navpanes=0` : url;
      return () => URL.revokeObjectURL(url);
    },
    [content, type],
  );
}

/** Czy element był już widoczny. Miniatury pod długą wiadomością pobierają się dopiero po przewinięciu do nich. */
export function useSeen<T extends Element>() {
  const ref = useRef<T>(null);
  const [seen, setSeen] = useState(() => typeof IntersectionObserver === "undefined");
  useEffect(() => {
    if (seen || !ref.current) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) setSeen(true);
      },
      { rootMargin: "200px" },
    );
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, [seen]);
  return { ref, seen };
}
