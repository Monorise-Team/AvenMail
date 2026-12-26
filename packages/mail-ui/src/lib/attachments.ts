"use client";

import {
  attachmentsLabel,
  errorMessage,
  isStored,
  limitConcurrency,
  previewType,
  type MailFile,
} from "@aven/client/display";
import { queryOptions, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";
import { useMailClient } from "./context.js";

/** Każde pobranie to osobne połączenie z serwerem poczty, a serwery wpuszczają ich najwyżej kilka naraz. */
const inTurn = limitConcurrency(3);

/** Tyle zostaje w pamięci pobrany plik, gdy nic go już nie pokazuje. */
const KEEP_MS = 2 * 60_000;

/** Zawartość pliku. Z urządzenia jest od razu, ze skrzynki pobiera się raz na miniaturę, podgląd i zapis. */
function useFileQuery() {
  const { client } = useMailClient();
  return (accountId: string, file: MailFile) =>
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
  return useQuery({ ...useFileQuery()(accountId, file), enabled });
}

/** Funkcja, która daje bajty pliku do zapisania; korzysta z pliku pobranego już na miniaturę. */
export function useReadFile(): (accountId: string, file: MailFile) => Promise<ArrayBuffer> {
  const queryClient = useQueryClient();
  const query = useFileQuery();
  return (accountId, file) => queryClient.fetchQuery(query(accountId, file));
}

/** Zapis plików na urządzeniu i komunikat o wyniku. */
export function useDownload(accountOf: (file: MailFile) => string) {
  const { saveFile } = useMailClient();
  const readFile = useReadFile();
  const { mutate, isPending, variables, data, error } = useMutation({
    mutationFn: async (files: readonly MailFile[]) => {
      const saved: (string | null)[] = [];
      for (const file of files) saved.push(await saveFile(file.name, await readFile(accountOf(file), file)));
      return saved;
    },
  });
  const text = error ? errorMessage(error) : savedLabel(data ?? []);
  return {
    download: mutate,
    pending: isPending ? variables : [],
    status: text ? { text, failed: Boolean(error) } : null,
  };
}

/** Gdzie są zapisane pliki; `null`, gdy pokazuje to sama przeglądarka. */
export function savedLabel(saved: readonly (string | null)[]): string | null {
  const names = saved.filter((name) => name !== null);
  if (!names.length) return null;
  return `Zapisano w folderze Pobrane: ${names.length === 1 ? names[0] : attachmentsLabel(names.length)}`;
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

/**
 * Czy element był już widoczny. Miniatury pod długą wiadomością pobierają się dopiero po przewinięciu do nich,
 * a z `delay` pomijamy te, które tylko przemknęły.
 */
export function useSeen<T extends Element>(delay = 0) {
  const ref = useRef<T>(null);
  const [seen, setSeen] = useState(() => typeof IntersectionObserver === "undefined");
  useEffect(() => {
    if (seen || !ref.current) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const observer = new IntersectionObserver(
      (entries) => {
        clearTimeout(timer);
        if (entries.at(-1)?.isIntersecting) timer = setTimeout(() => setSeen(true), delay);
      },
      { rootMargin: "200px" },
    );
    observer.observe(ref.current);
    return () => {
      clearTimeout(timer);
      observer.disconnect();
    };
  }, [delay, seen]);
  return { ref, seen };
}
