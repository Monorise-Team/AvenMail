import type { Folder } from "@aven/client";
import type { IconComponent } from "@monorise-team/mobile/ui";
import Archive from "lucide-react-native/icons/archive";
import FileText from "lucide-react-native/icons/file-text";
import PlainFolder from "lucide-react-native/icons/folder";
import Inbox from "lucide-react-native/icons/inbox";
import Send from "lucide-react-native/icons/send";
import ShieldAlert from "lucide-react-native/icons/shield-alert";
import Star from "lucide-react-native/icons/star";
import Trash2 from "lucide-react-native/icons/trash-2";

const ROLE_ICONS: Record<NonNullable<Folder["role"]>, IconComponent> = {
  inbox: Inbox,
  flagged: Star,
  drafts: FileText,
  sent: Send,
  archive: Archive,
  junk: ShieldAlert,
  trash: Trash2,
  all: PlainFolder,
};

/** Ta sama ikona folderu co w pasku bocznym przeglądarki. */
export function FolderIcon({ role, color }: { role: Folder["role"]; color: string }) {
  const Icon = role ? ROLE_ICONS[role] : PlainFolder;
  return <Icon size={20} color={color} />;
}
