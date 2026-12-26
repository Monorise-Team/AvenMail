import { ALL_MAILBOXES_LABEL, canManageMailboxes, canReadMail } from "@aven/client/display";
import { OptionItem, Separator, Sheet, useMobileTheme } from "@monorise-team/mobile/ui";
import { useNavigation } from "@react-navigation/native";
import Mails from "lucide-react-native/icons/mails";
import Plus from "lucide-react-native/icons/plus";
import { StyleSheet, View } from "react-native";
import { useAppState } from "../app-state";
import type { RootNavigation } from "../navigation";
import { useAccount, useAccounts, useOpenMailboxes } from "../queries";
import { RowAvatar } from "./RowAvatar";

/** Przełączanie skrzynek, jak w menu nad folderami w przeglądarce. */
export function AccountSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { capabilities, openAccount, openAllMailboxes } = useAppState();
  const { colors } = useMobileTheme();
  const navigation = useNavigation<RootNavigation>();
  const { data: accounts = [] } = useAccounts();
  const current = useAccount();
  const { all } = useOpenMailboxes();
  return (
    <Sheet open={open} title="Skrzynki" onClose={onClose}>
      {canReadMail(capabilities) && accounts.length > 1 ? (
        <OptionItem
          label={ALL_MAILBOXES_LABEL}
          description={`Skrzynki: ${accounts.length}`}
          leading={
            <View style={[styles.allIcon, { backgroundColor: colors.selected }]}>
              <Mails size={18} color={colors.accentText} />
            </View>
          }
          selected={all}
          onPress={() => {
            onClose();
            if (!all) openAllMailboxes();
          }}
        />
      ) : null}
      {accounts.map((account) => (
        <OptionItem
          key={account.id}
          label={account.displayName ?? account.email}
          description={account.displayName ? account.email : undefined}
          leading={<RowAvatar name={account.displayName ?? account.email} seed={account.email} />}
          selected={!all && account.id === current?.id}
          onPress={() => {
            onClose();
            if (all || account.id !== current?.id) openAccount(account.id);
          }}
        />
      ))}
      {canManageMailboxes(capabilities) ? (
        <>
          <Separator />
          <OptionItem
            label="Dodaj skrzynkę"
            leading={
              <View style={styles.icon}>
                <Plus size={20} color={colors.textSecondary} />
              </View>
            }
            onPress={() => {
              onClose();
              navigation.navigate("AddAccount");
            }}
          />
        </>
      ) : null}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  allIcon: { width: 32, height: 32, borderRadius: 16, alignItems: "center", justifyContent: "center" },
  // Tyle miejsca co awatar, żeby nazwy były w jednej linii
  icon: { width: 32, alignItems: "center" },
});
