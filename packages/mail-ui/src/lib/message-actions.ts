"use client";

import {
  changePages,
  errorMessage,
  folderLabel,
  movedLabel,
  removedLabel,
  removesPermanently,
} from "@aven/client/display";
import { MAX_BATCH, type BatchAction, type Folder, type Message, type MessagePage } from "@aven/contracts";
import { useToast } from "@monorise-team/ui";
import { useMutation, useQueryClient, type InfiniteData } from "@tanstack/react-query";
import { useState } from "react";
import { useMailClient } from "./context.js";

interface Change {
  folder: string;
  uids: readonly number[];
  action: BatchAction;
  /** Powrót na poprzednie miejsce; sam nie proponuje już „Cofnij”. */
  undoing?: boolean;
}

export interface MessageActions {
  setFlags: (uids: readonly number[], flags: { seen?: boolean; flagged?: boolean }) => void;
  move: (uids: readonly number[], to: string) => void;
  /** Brak, gdy otwarty jest folder, z którego nie ma dokąd archiwizować. */
  archive?: (uids: readonly number[]) => void;
  /** Usunięcie na stałe najpierw o to pyta (`asked`). */
  remove: (uids: readonly number[]) => void;
  /** Wiadomości, o których usunięcie na stałe trzeba zapytać. */
  asked: readonly number[] | null;
  confirmRemoval: () => void;
  cancelRemoval: () => void;
}

/**
 * Działania na wiadomościach otwartego folderu. Lista zmienia się od razu, a po błędzie wraca do poprzedniego stanu.
 * `onTaken` dostaje wiadomości, które znikają z folderu, zanim odpowie serwer poczty.
 */
export function useMessageActions(
  accountId: string | null,
  folder: string,
  folders: readonly Folder[],
  onTaken: (uids: readonly number[]) => void,
): MessageActions {
  const { client } = useMailClient();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [asked, setAsked] = useState<readonly number[] | null>(null);
  const mutationKey = ["change-messages", accountId];

  const { mutate } = useMutation({
    mutationKey,
    mutationFn: async ({ folder: from, uids, action }: Change) => {
      const moved = { folder: null as string | null, uids: [] as number[] };
      let permanently = false;
      for (let start = 0; start < uids.length; start += MAX_BATCH) {
        const part = uids.slice(start, start + MAX_BATCH);
        const result = await client.mail.change(accountId!, { folder: from, uids: part, action });
        permanently = result.permanently;
        if (!result.moved) continue;
        moved.folder = result.moved.folder;
        moved.uids.push(...result.moved.uids);
      }
      return { moved, permanently };
    },
    onMutate: async ({ folder: from, uids, action }) => {
      const queryKey = ["messages", accountId, from];
      await queryClient.cancelQueries({ queryKey });
      const before = queryClient.getQueriesData<InfiniteData<MessagePage>>({ queryKey });
      const changed = new Set(uids);
      queryClient.setQueriesData<InfiniteData<MessagePage>>({ queryKey }, (data) =>
        data ? { ...data, pages: changePages(data.pages, changed, action) } : data,
      );
      if (action.type === "flags") {
        const { seen, flagged } = action;
        // Otwarta wiadomość żyje osobno od listy, więc bez tego gwiazdka przy niej zostałaby stara
        for (const uid of uids) {
          queryClient.setQueryData<Message>(["message", accountId, from, uid], (message) =>
            message ? { ...message, seen: seen ?? message.seen, flagged: flagged ?? message.flagged } : message,
          );
        }
      }
      return { before };
    },
    onError: (error, { uids, action, folder: from }, context) => {
      for (const [queryKey, data] of context?.before ?? []) queryClient.setQueryData(queryKey, data);
      if (action.type === "flags") {
        for (const uid of uids) void queryClient.invalidateQueries({ queryKey: ["message", accountId, from, uid] });
      }
      toast({ tone: "danger", title: "Nie udało się zmienić wiadomości", description: errorMessage(error) });
    },
    onSuccess: ({ moved, permanently }, { folder: from, uids, action, undoing }) => {
      if (action.type === "flags") return;
      if (undoing) toast({ title: "Cofnięto" });
      else if (permanently) toast({ title: removedLabel(uids.length) });
      else if (moved.folder) {
        const { folder: to, uids: movedUids } = moved;
        const target = folders.find(({ path }) => path === to);
        toast({
          title: movedLabel(uids.length, target ? folderLabel(target) : to),
          duration: 8000,
          progress: true,
          // Bez nowych numerów z serwera poczty nie wiadomo, które wiadomości przenieść z powrotem
          action:
            movedUids.length === uids.length
              ? {
                  label: "Cofnij",
                  onClick: () =>
                    mutate({ folder: to, uids: movedUids, action: { type: "move", to: from }, undoing: true }),
                }
              : undefined,
        });
      }
    },
    onSettled: async (_, error, { action }) => {
      // Odświeżenie w trakcie następnego działania na chwilę cofnęłoby jego skutek na liście
      if (queryClient.isMutating({ mutationKey }) > 1) return;
      const flagsOnly = action.type === "flags" && !error;
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["folders", accountId] }),
        flagsOnly ? null : queryClient.invalidateQueries({ queryKey: ["messages", accountId] }),
        flagsOnly ? null : queryClient.invalidateQueries({ queryKey: ["thread", accountId] }),
      ]);
    },
  });

  const take = (uids: readonly number[], action: BatchAction) => {
    if (!uids.length) return;
    onTaken(uids);
    mutate({ folder, uids, action });
  };
  const role = folders.find(({ path }) => path === folder)?.role;

  return {
    setFlags: (uids, flags) => {
      if (uids.length) mutate({ folder, uids, action: { type: "flags", ...flags } });
    },
    move: (uids, to) => {
      if (to !== folder) take(uids, { type: "move", to });
    },
    archive:
      role === "archive" || role === "all" || role === "drafts" ? undefined : (uids) => take(uids, { type: "archive" }),
    remove: (uids) => {
      if (removesPermanently(folders, folder)) setAsked(uids.length ? uids : null);
      else take(uids, { type: "delete" });
    },
    asked,
    confirmRemoval: () => {
      if (asked) take(asked, { type: "delete" });
      setAsked(null);
    },
    cancelRemoval: () => setAsked(null),
  };
}
