import { canManageMailboxes, canReadMail, canSendMail, UNDO_SECONDS, type UndoSeconds } from "@aven/client/display";
import {
  AppearanceControls,
  AppText,
  Banner,
  Button,
  Card,
  IconButton,
  ListItem,
  ScreenHeader,
  SegmentedControl,
  Separator,
  Skeleton,
  SwitchItem,
  useMobileTheme,
} from "@monorise-team/mobile/ui";
import { useNavigation } from "@react-navigation/native";
import LogOut from "lucide-react-native/icons/log-out";
import Plus from "lucide-react-native/icons/plus";
import Settings2 from "lucide-react-native/icons/settings-2";
import { useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { describeError, fullName } from "../api";
import { useAppState } from "../app-state";
import type { RootNavigation } from "../navigation";
import { useOutbox } from "../outbox";
import { RowAvatar } from "../parts/RowAvatar";
import { useAccounts } from "../queries";
import { APP_VERSION } from "../session";
import { useTrustedSenders } from "../trusted-senders";

/** Podłączone skrzynki; dotknięcie otwiera skrzynkę. */
function Accounts({ onOpen }: { onOpen: () => void }) {
  const { capabilities, openAccount } = useAppState();
  const navigation = useNavigation<RootNavigation>();
  const { data: accounts, error, isPending } = useAccounts();
  const canAdd = canManageMailboxes(capabilities);
  const canOpenSettings = canSendMail(capabilities) || canAdd;
  return (
    <Card style={styles.list}>
      <View style={styles.cardHeader}>
        <AppText variant="heading">Skrzynki</AppText>
        <AppText variant="muted">
          AvenMail łączy się z Twoją pocztą przez IMAP i SMTP. Treści maili nie zapisujemy na serwerze ani w telefonie.
        </AppText>
        {error ? <Banner tone="danger" message={describeError(error)} /> : null}
      </View>
      {isPending ? (
        <View accessible aria-busy aria-label="Wczytywanie skrzynek" style={styles.skeleton}>
          <Skeleton style={styles.skeletonRow} />
        </View>
      ) : (
        accounts?.map((account) => (
          <View key={account.id}>
            <Separator />
            <View style={styles.accountRow}>
              <View style={styles.accountMain}>
                <ListItem
                  title={account.displayName ?? account.email}
                  subtitle={account.displayName ? account.email : undefined}
                  leading={<RowAvatar name={account.displayName ?? account.email} seed={account.email} />}
                  onPress={() => {
                    openAccount(account.id);
                    onOpen();
                  }}
                />
              </View>
              {canOpenSettings ? (
                <IconButton
                  icon={Settings2}
                  label={`Ustawienia skrzynki ${account.email}`}
                  onPress={() => navigation.navigate("Mailbox", { accountId: account.id })}
                />
              ) : null}
            </View>
          </View>
        ))
      )}
      {canAdd ? (
        <View style={styles.action}>
          <Button
            variant="outline"
            icon={Plus}
            label="Dodaj skrzynkę"
            onPress={() => navigation.navigate("AddAccount")}
          />
        </View>
      ) : null}
    </Card>
  );
}

/** Wejście na listę nadawców, od których obrazy widać od razu. */
function TrustedSendersRow() {
  const navigation = useNavigation<RootNavigation>();
  const { data: senders } = useTrustedSenders();
  return (
    <ListItem
      title="Zaufani nadawcy"
      subtitle="Ich obrazy z internetu widać od razu."
      meta={senders ? String(senders.length) : undefined}
      onPress={() => navigation.navigate("TrustedSenders")}
    />
  );
}

const UNDO_OPTIONS = UNDO_SECONDS.map((seconds) => ({
  key: String(seconds) as `${UndoSeconds}`,
  label: seconds ? `${seconds} s` : "Brak",
}));

/** Ustawienia: wygląd, poczta, skrzynki i konto. */
export function Settings({ onOpenAccount }: { onOpenAccount: () => void }) {
  const { me, capabilities, appearance, changeAppearance, preferences, changePreferences, signOut } = useAppState();
  const { gap, radius } = useMobileTheme();
  const outbox = useOutbox();
  const [signingOut, setSigningOut] = useState(false);
  /** Czekające wiadomości najpierw wychodzą; niewysłana wraca do okna pisania i zatrzymuje wylogowanie. */
  const sendAndSignOut = async () => {
    if (await outbox.flush()) await signOut();
  };
  return (
    <>
      <ScreenHeader title="Ustawienia" />
      <ScrollView
        style={[styles.scroll, { borderRadius: radius.card }]}
        contentContainerStyle={{ gap }}
        showsVerticalScrollIndicator={false}
      >
        <Card>
          <AppText variant="heading">Wygląd</AppText>
          <AppearanceControls appearance={appearance} onChange={changeAppearance} />
        </Card>
        <Card style={styles.list}>
          <View style={styles.cardHeader}>
            <AppText variant="heading">Poczta</AppText>
          </View>
          <Separator />
          <SwitchItem
            title="Grupuj w rozmowy"
            description="Wiadomość i odpowiedzi na nią są na liście jednym wierszem."
            value={preferences.groupThreads}
            onChange={(groupThreads) => changePreferences({ groupThreads })}
          />
          <Separator />
          <View style={styles.setting}>
            <View>
              <AppText>Cofanie wysyłki</AppText>
              <AppText variant="muted">Tyle czasu wiadomość czeka po „Wyślij” na „Cofnij”.</AppText>
            </View>
            <SegmentedControl
              label="Cofanie wysyłki"
              options={UNDO_OPTIONS}
              value={`${preferences.undoSeconds}`}
              onChange={(key) => changePreferences({ undoSeconds: Number(key) as UndoSeconds })}
            />
          </View>
          {canReadMail(capabilities) ? (
            <>
              <Separator />
              <TrustedSendersRow />
            </>
          ) : null}
        </Card>
        <Accounts onOpen={onOpenAccount} />
        <Card style={styles.list}>
          <View style={styles.cardHeader}>
            <AppText variant="heading">Konto</AppText>
          </View>
          {me ? (
            <ListItem
              title={fullName(me)}
              subtitle={`${me.account.email}\n${me.organization.name}`}
              leading={<RowAvatar name={fullName(me)} seed={me.account.id} size={40} />}
            />
          ) : null}
          <View style={styles.action}>
            <Button
              variant="outline"
              icon={LogOut}
              label="Wyloguj się"
              busy={signingOut}
              onPress={() => {
                setSigningOut(true);
                void sendAndSignOut().finally(() => setSigningOut(false));
              }}
            />
            <AppText variant="muted" style={styles.version}>
              Wersja aplikacji: {APP_VERSION}
            </AppText>
          </View>
        </Card>
      </ScrollView>
    </>
  );
}

const styles = StyleSheet.create({
  // Przewinięte karty kończą się zaokrągleniem, jak karty na pozostałych ekranach
  scroll: { flex: 1, overflow: "hidden" },
  list: { padding: 0, gap: 0 },
  cardHeader: { padding: 16, paddingBottom: 12, gap: 6 },
  accountRow: { flexDirection: "row", alignItems: "center", paddingRight: 6 },
  accountMain: { flex: 1 },
  setting: { padding: 16, gap: 10 },
  skeleton: { padding: 16, paddingTop: 0 },
  skeletonRow: { height: 40 },
  action: { padding: 16, paddingTop: 4, gap: 12 },
  version: { textAlign: "center" },
});
