import type { AvenClient } from "@aven/client";
import { queryOptions } from "@tanstack/react-query";

/** Rozmowa otwartej wiadomości: pytamy o nią już przy otwieraniu, a czyta ją `Conversation`. */
export const threadQuery = (client: AvenClient, accountId: string, folder: string, uid: number) =>
  queryOptions({
    queryKey: ["thread", accountId, folder, uid],
    queryFn: () => client.mail.thread(accountId, folder, uid),
    staleTime: 60_000,
  });
