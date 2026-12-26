import { moveTargets } from "@aven/client/display";
import { Button, OptionItem, ScreenHeader, Sheet, useMobileTheme, type IconComponent } from "@monorise-team/mobile/ui";
import Archive from "lucide-react-native/icons/archive";
import FolderInput from "lucide-react-native/icons/folder-input";
import Mail from "lucide-react-native/icons/mail";
import MailOpen from "lucide-react-native/icons/mail-open";
import Star from "lucide-react-native/icons/star";
import StarOff from "lucide-react-native/icons/star-off";
import Trash2 from "lucide-react-native/icons/trash-2";
import { useState } from "react";
import { useMessageActions } from "../message-actions";
import { useFolders, useLoadedThreads } from "../queries";
import { flagChoices, selectionMailbox, type FlagChoice } from "../selection";
import type { ListSelection } from "../use-selection";
import { ActionBar } from "./ActionBar";
import { FolderOptions } from "./FolderOptions";

export interface SelectionProps {
  accountIds: readonly string[];
  folder: string;
  selection: ListSelection;
}

/** Nagłówek w trakcie zaznaczania: liczba wierszy i zaznaczenie całej wczytanej listy. */
export function SelectionHeader({
  accountIds,
  folder,
  selection,
  query = null,
}: SelectionProps & { query?: string | null }) {
  const loadedThreads = useLoadedThreads(accountIds, folder, query);
  return (
    <ScreenHeader title={`Zaznaczone: ${selection.threads.length}`} onBack={selection.clear}>
      <Button
        size="sm"
        variant="secondary"
        label="Zaznacz wszystkie"
        onPress={() => selection.select(loadedThreads())}
      />
    </ScreenHeader>
  );
}

const FLAG_ICONS: Record<FlagChoice["key"], IconComponent> = {
  read: MailOpen,
  unread: Mail,
  starred: Star,
  plain: StarOff,
};

/** Działania na zaznaczonych, na miejscu dolnego paska. Każde kończy zaznaczanie. */
export function SelectionBar({ accountIds, folder, selection }: SelectionProps) {
  const { colors } = useMobileTheme();
  const singleAccountId = selectionMailbox(selection.threads, accountIds);
  const { data: folders = [] } = useFolders(singleAccountId ?? undefined);
  const actions = useMessageActions(accountIds, folder, selection.clear);
  // Treść zostaje po zamknięciu, żeby arkusz nie znikał pusty
  const [sheet, setSheet] = useState<{ kind: "move" | "flags"; open: boolean }>({ kind: "move", open: false });
  const closeSheet = () => setSheet(({ kind }) => ({ kind, open: false }));
  const targets = singleAccountId ? moveTargets(folders, folder) : [];
  const uids = [...selection.uids];
  const { archive } = actions;
  return (
    <>
      <ActionBar
        label="Działania na zaznaczonych"
        actions={[
          ...(archive
            ? [
                {
                  icon: Archive,
                  label: "Archiwizuj",
                  description: "Archiwizuj zaznaczone",
                  onPress: () => archive(uids),
                },
              ]
            : []),
          {
            icon: FolderInput,
            label: "Przenieś",
            description: "Przenieś zaznaczone do folderu",
            disabled: targets.length === 0,
            onPress: () => setSheet({ kind: "move", open: true }),
          },
          {
            icon: MailOpen,
            label: "Oznacz",
            description: "Oznacz zaznaczone jako",
            onPress: () => setSheet({ kind: "flags", open: true }),
          },
          { icon: Trash2, label: "Usuń", description: "Usuń zaznaczone", onPress: () => actions.remove(uids) },
        ]}
      />
      <Sheet
        open={sheet.open}
        title={sheet.kind === "move" ? "Przenieś do folderu" : "Oznacz jako"}
        onClose={closeSheet}
      >
        {sheet.kind === "move" ? (
          <FolderOptions
            folders={targets}
            onSelect={(path) => {
              closeSheet();
              actions.move(uids, path);
            }}
          />
        ) : (
          flagChoices(selection.threads).map(({ key, label, flags }) => {
            const Icon = FLAG_ICONS[key];
            return (
              <OptionItem
                key={key}
                label={label}
                leading={<Icon size={20} color={colors.textSecondary} />}
                onPress={() => {
                  closeSheet();
                  actions.setFlags(uids, flags);
                  selection.clear();
                }}
              />
            );
          })
        )}
      </Sheet>
    </>
  );
}
