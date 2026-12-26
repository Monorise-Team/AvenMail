import type { AvenClient } from "@aven/client";
import {
  isPicture,
  isStored,
  limitConcurrency,
  loadMailboxesPage,
  nextMailboxesPage,
  periodStart,
  previewType,
  type FilePeriod,
  type LibraryFile,
  type MailboxesPage,
  type MailboxesPageParam,
} from "@aven/client/display";
import type { FilesPage } from "@aven/contracts";
import { infiniteQueryOptions, useQuery, type InfiniteData, type QueryClient } from "@tanstack/react-query";
import { useCallback } from "react";
import { assertNotRefused } from "./all-mailboxes.js";
import { useMailClient } from "./context.js";

const FILES = "files";

/** Spis plików z wybranych skrzynek. Bez folderu serwer przegląda Odebrane, Wysłane i Archiwum. */
export const mailboxFilesQuery = (
  client: AvenClient,
  queryClient: QueryClient,
  accountIds: readonly string[],
  folder: string | null,
  period: FilePeriod,
) =>
  infiniteQueryOptions({
    queryKey: [FILES, accountIds, folder, period],
    queryFn: ({ pageParam }): Promise<MailboxesPage<FilesPage>> => {
      const since = periodStart(period);
      return loadMailboxesPage(pageParam, (accountId, page) => {
        assertNotRefused(queryClient, accountId);
        return client.mail.files(accountId, { page, ...(folder && { folder }), ...(since && { since }) });
      });
    },
    initialPageParam: { page: 1, accountIds } as MailboxesPageParam,
    getNextPageParam: nextMailboxesPage,
    staleTime: 60_000,
    // Każda strona to przeszukanie całych folderów, więc nie powtarzamy go przy każdym powrocie do okna
    refetchOnWindowFocus: false,
  });

/** Pobiera spis od początku. Bez skracania do pierwszej strony odświeżyłyby się po kolei wszystkie obejrzane. */
export async function refreshFiles(queryClient: QueryClient): Promise<void> {
  // Najpierw foldery: po nich widać, czy skrzynka z odrzuconym hasłem już działa
  await queryClient.invalidateQueries({ queryKey: ["folders"] });
  queryClient.setQueriesData<InfiniteData<MailboxesPage<FilesPage>, MailboxesPageParam>>(
    { queryKey: [FILES] },
    (data) => data && { pages: data.pages.slice(0, 1), pageParams: data.pageParams.slice(0, 1) },
  );
  await queryClient.invalidateQueries({ queryKey: [FILES] });
}

/** Po przeniesieniu albo usunięciu wiadomości jej pliki mają inny adres; spis pobierze się przy następnym otwarciu. */
export const forgetFiles = (queryClient: QueryClient): void =>
  void queryClient.invalidateQueries({ queryKey: [FILES], refetchType: "none" });

/** Osobna kolejka, żeby miniatury z całej skrzynki nie zatrzymywały pliku, który ktoś właśnie otwiera. */
const inTurn = limitConcurrency(2);
/** Większych zdjęć nie pobieramy tylko po to, żeby pokazać miniaturę. */
const THUMBNAIL_LIMIT = 8 * 1024 * 1024;
/** Krótszy bok miniatury i granica dla bardzo długich obrazów, w pikselach. */
const SHORT_SIDE = 360;
const LONG_SIDE = 1600;

/** Zmniejsza zdjęcie, żeby setki miniatur nie trzymały w pamięci całych plików. */
async function shrink(content: ArrayBuffer, type: string): Promise<Blob> {
  const image = await createImageBitmap(new Blob([content], { type }));
  const { width, height } = image;
  const scale = Math.min(1, SHORT_SIDE / Math.min(width, height), LONG_SIDE / Math.max(width, height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  canvas.getContext("2d")?.drawImage(image, 0, 0, canvas.width, canvas.height);
  image.close();
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error("Nie udało się zmniejszyć zdjęcia"))),
      "image/webp",
      0.8,
    ),
  );
}

/** Miniatura zdjęcia ze spisu. `image` wstawia ją do `<img>`; gdy jej nie ma, zostaje ikona rodzaju. */
export function useThumbnail({ accountId, file }: LibraryFile, visible: boolean) {
  const { client } = useMailClient();
  const { source } = file;
  const { data, isFetching } = useQuery({
    queryKey: ["thumbnail", accountId, file.key],
    queryFn: ({ signal }) =>
      inTurn(async () => {
        // Plik mógł zniknąć z ekranu, zanim przyszła jego kolej
        signal.throwIfAborted();
        if (!isStored(source)) return shrink(await source.arrayBuffer(), previewType(file)!);
        return shrink(
          await client.mail.attachment(accountId, source.folder, source.uid, source.id),
          previewType(file)!,
        );
      }),
    enabled: visible && isPicture(file) && file.size <= THUMBNAIL_LIMIT,
    staleTime: Infinity,
    gcTime: 30 * 60_000,
    retry: false,
  });
  const image = useCallback(
    (element: HTMLImageElement | null) => {
      if (!element || !data) return;
      const url = URL.createObjectURL(data);
      element.src = url;
      return () => URL.revokeObjectURL(url);
    },
    [data],
  );
  return { image: data && image, loading: isFetching };
}
