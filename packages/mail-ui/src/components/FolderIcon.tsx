import type { FolderRole } from "@aven/contracts";
import { Archive, FileText, Folder, Inbox, Send, ShieldAlert, Star, Trash2 } from "lucide-react";
import type { ReactNode } from "react";

/** Ikona folderu według roli; `own` to folder założony przez osobę. */
export const FOLDER_ICONS: Readonly<Record<FolderRole | "own", ReactNode>> = {
  inbox: <Inbox />,
  flagged: <Star />,
  drafts: <FileText />,
  sent: <Send />,
  archive: <Archive />,
  junk: <ShieldAlert />,
  trash: <Trash2 />,
  all: <Folder />,
  own: <Folder />,
};
