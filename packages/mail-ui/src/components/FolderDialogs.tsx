"use client";

import {
  emptyFolderLabel,
  emptyFolderQuestion,
  folderLabel,
  folderNameProblem,
  folderNodes,
  folderRemovalQuestion,
} from "@aven/client/display";
import type { Folder } from "@aven/contracts";
import { ConfirmDialog, InputDialog } from "@monorise-team/ui";
import type { FolderActions } from "../lib/folder-actions.js";

/** Okna do zmian folderów: nazwa nowego albo zmienianego oraz potwierdzenie usunięcia i opróżnienia. */
export function FolderDialogs({ folders, actions }: { folders: readonly Folder[]; actions: FolderActions }) {
  const { task, asking, cancel } = actions;
  const dialog = {
    open: asking,
    onOpenChange: (open: boolean) => {
      if (!open) cancel();
    },
  };
  if (!task) return null;
  if (task.kind === "create") {
    const { parent } = task;
    return (
      <InputDialog
        {...dialog}
        title={parent ? `Nowy folder w „${folderLabel(parent)}”` : "Nowy folder"}
        label="Nazwa folderu"
        placeholder={parent ? undefined : "np. Klienci"}
        validate={(name) => folderNameProblem(folders, name, parent)}
        confirmLabel="Utwórz"
        onConfirm={(name) => actions.create(name, parent)}
      />
    );
  }
  const { folder } = task;
  const name = folderLabel(folder);
  if (task.kind === "rename") {
    const parent = folderNodes(folders).find((node) => node.folder.path === folder.path)?.parent?.folder ?? null;
    return (
      <InputDialog
        {...dialog}
        title="Zmień nazwę folderu"
        label="Nazwa folderu"
        defaultValue={folder.name}
        validate={(value) => folderNameProblem(folders, value, parent, folder)}
        onConfirm={(value) => actions.rename(folder, value)}
      />
    );
  }
  return task.kind === "remove" ? (
    <ConfirmDialog
      {...dialog}
      title={`Usunąć folder „${name}”?`}
      description={folderRemovalQuestion(folders, folder)}
      confirmLabel="Usuń folder"
      danger
      onConfirm={() => actions.remove(folder)}
    />
  ) : (
    <ConfirmDialog
      {...dialog}
      title={`Opróżnić ${name}?`}
      description={emptyFolderQuestion(folder)}
      confirmLabel={emptyFolderLabel(folder) ?? "Opróżnij"}
      danger
      onConfirm={() => actions.empty(folder)}
    />
  );
}
