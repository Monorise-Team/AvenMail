"use client";

import {
  changeFolder,
  FOLDER_CHANGE_FAILED,
  folderChangedLabel,
  folderProblem,
  isInside,
  type FolderChange,
} from "@aven/client/display";
import type { Folder } from "@aven/contracts";
import { useToast } from "@monorise-team/ui";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useMailClient } from "./context.js";

/** Zmiana folderu, która najpierw pyta o nazwę albo o potwierdzenie. */
export type FolderTask =
  | { kind: "create"; parent: Folder | null }
  | { kind: "rename"; folder: Folder }
  | { kind: "remove"; folder: Folder }
  | { kind: "empty"; folder: Folder };

export interface FolderActions {
  /** Otwarte pytanie; po zamknięciu zostaje do końca animacji okna. */
  task: FolderTask | null;
  asking: boolean;
  ask: (task: FolderTask) => void;
  cancel: () => void;
  create: (name: string, parent: Folder | null) => void;
  rename: (folder: Folder, name: string) => void;
  /** Przenosi folder z podfolderami; `null` to najwyższy poziom. */
  moveTo: (folder: Folder, parent: string | null) => void;
  remove: (folder: Folder) => void;
  empty: (folder: Folder) => void;
  markRead: (folder: Folder) => void;
}

interface FolderChanges {
  onMoved: (accountId: string, folder: Folder, path: string) => void;
  onRemoved: (accountId: string, folder: Folder) => void;
}

/**
 * Zmiany folderów otwartej skrzynki. `onMoved` dostaje folder i jego nową ścieżkę, a `onRemoved` usunięty folder, żeby
 * otwarta lista nie pytała serwera o folder, którego już nie ma. Skrzynka mogła się zmienić, zanim serwer odpowiedział.
 */
export function useFolderActions(accountId: string | null, { onMoved, onRemoved }: FolderChanges): FolderActions {
  const { client } = useMailClient();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [task, setTask] = useState<FolderTask | null>(null);
  const [asking, setAsking] = useState(false);

  const { mutate } = useMutation({
    mutationFn: ({ change, account }: { change: FolderChange; account: string }) =>
      changeFolder(client.mail, account, change),
    onSuccess: (path, { change, account }) => {
      toast({ title: folderChangedLabel(change) });
      if (change.kind === "update" && path !== null && path !== change.folder.path) {
        const { folder } = change;
        onMoved(account, folder, path);
        // Listy spod starej ścieżki już nic nie znaczą
        queryClient.removeQueries({
          type: "inactive",
          predicate: ({ queryKey: [, inAccount, inFolder] }) =>
            inAccount === account && typeof inFolder === "string" && isInside(folder, inFolder),
        });
      } else if (change.kind === "remove") onRemoved(account, change.folder);
      else if (change.kind === "read") {
        void queryClient.invalidateQueries({ queryKey: ["message", account, change.folder.path] });
      }
    },
    onError: (error, { change }) =>
      toast({ tone: "danger", title: FOLDER_CHANGE_FAILED[change.kind], description: folderProblem(error) }),
    onSettled: (_, __, { change, account }) => {
      const lists = change.kind === "create" ? ["folders"] : ["folders", "messages", "thread"];
      return Promise.all(lists.map((list) => queryClient.invalidateQueries({ queryKey: [list, account] })));
    },
  });
  const run = (change: FolderChange) => {
    if (accountId) mutate({ change, account: accountId });
  };

  return {
    task,
    asking,
    ask: (next) => {
      setTask(next);
      setAsking(true);
    },
    cancel: () => setAsking(false),
    create: (name, parent) => run({ kind: "create", name: name.trim(), parent: parent?.path ?? null }),
    rename: (folder, name) => {
      if (name.trim() !== folder.name) run({ kind: "update", folder, name: name.trim() });
    },
    moveTo: (folder, parent) => run({ kind: "update", folder, name: folder.name, parent }),
    remove: (folder) => run({ kind: "remove", folder }),
    empty: (folder) => run({ kind: "empty", folder }),
    markRead: (folder) => run({ kind: "read", folder }),
  };
}
