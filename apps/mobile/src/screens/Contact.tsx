import {
  canSendMail,
  CONTACT_ALL_MESSAGES_LABEL,
  CONTACT_ATTACHMENTS_TITLE,
  CONTACT_CARD_TITLE,
  CONTACT_EMPTY_MESSAGE,
  CONTACT_EMPTY_SUBJECT,
  CONTACT_LOAD_ERROR,
  CONTACT_LOADING_LABEL,
  CONTACT_RECENT_TITLE,
  CONTACT_RETRY_LABEL,
  CONTACT_SAME_COMPANY_TITLE,
  CONTACT_WRITE_LABEL,
  contactFromQuery,
  contactSearches,
  contactSearchFolder,
  displayName,
  folderLabel,
  formatAddresses,
  listDate,
  mergeContactMessages,
  newDraft,
  sameCompany,
} from "@aven/client/display";
import {
  AppText,
  Avatar,
  Button,
  Card,
  EmptyState,
  ListItem,
  Screen,
  ScreenHeader,
  SectionHeader,
  Separator,
  Skeleton,
  useMobileTheme,
} from "@monorise-team/mobile/ui";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { useQueries } from "@tanstack/react-query";
import MailOpen from "lucide-react-native/icons/mail-open";
import Paperclip from "lucide-react-native/icons/paperclip";
import RefreshCw from "lucide-react-native/icons/refresh-cw";
import SearchIcon from "lucide-react-native/icons/search";
import PenSquare from "lucide-react-native/icons/square-pen";
import { Fragment, useMemo } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { client } from "../api";
import { useAppState } from "../app-state";
import type { RootStackParams } from "../navigation";
import { RowAvatar } from "../parts/RowAvatar";
import { useAccounts, useContacts, useFolders } from "../queries";

/** Karta kontaktu: ostatnie wiadomości, wiadomości z załącznikami i osoby z tej samej firmy (tylko w pamięci). */
export function Contact({ route, navigation }: NativeStackScreenProps<RootStackParams, "Contact">) {
  const { accountId, folder, address } = route.params;
  const { capabilities } = useAppState();
  const { colors, gap } = useMobileTheme();
  const account = useAccounts().data?.find((item) => item.id === accountId);
  const { data: folders = [] } = useFolders(accountId);
  const { data: contacts = [] } = useContacts(accountId);

  const searches = useMemo(() => contactSearches(address.address, folders, folder), [address.address, folders, folder]);
  const results = useQueries({
    queries: searches.map((item) => ({
      queryKey: ["contact-search", accountId, item.folder, item.query] as const,
      queryFn: () => client.mail.search(accountId, item.folder, item.query, 1, 10),
      staleTime: 60_000,
      retry: false,
    })),
  });

  const recentMessages = mergeContactMessages(
    searches.flatMap((item, index) => {
      const data = results[index]?.data;
      return item.kind === "messages" && data ? [{ folder: item.folder, messages: data.messages }] : [];
    }),
  );
  const fileMessages = mergeContactMessages(
    searches.flatMap((item, index) => {
      const data = results[index]?.data;
      return item.kind === "files" && data ? [{ folder: item.folder, messages: data.messages }] : [];
    }),
  );
  const colleagues = sameCompany(contacts, address.address, account?.email ?? "");

  const anyPending = results.some((result) => result.isPending);
  const anyError = results.some((result) => result.isError);
  const showSkeleton = anyPending && recentMessages.length === 0 && fileMessages.length === 0;
  const showEmpty =
    !anyPending && !anyError && recentMessages.length === 0 && fileMessages.length === 0 && colleagues.length === 0;

  const senderName = displayName(address);
  const canSend = canSendMail(capabilities) && account !== undefined;
  const searchQueryText = contactFromQuery(address.address);
  const targetFolder = contactSearchFolder(folders, folder);

  const folderNameOf = (path: string): string | undefined => {
    if (path === folder) return undefined;
    const match = folders.find((item) => item.path === path);
    return match ? folderLabel(match) : path;
  };

  const retryFailed = () => {
    for (const result of results) {
      if (result.isError) void result.refetch();
    }
  };

  return (
    <Screen>
      <View style={[styles.fill, { padding: gap, gap }]}>
        <ScreenHeader title={CONTACT_CARD_TITLE} onBack={() => navigation.goBack()} />
        <Card fill style={styles.card}>
          <ScrollView contentContainerStyle={styles.scroll}>
            <View style={styles.header}>
              <Avatar name={senderName} seed={address.address} size={56} />
              <View style={styles.identity}>
                <AppText variant="title" selectable style={styles.name}>
                  {senderName}
                </AppText>
                {address.name && address.name !== address.address ? (
                  <AppText variant="muted" selectable>
                    {address.address}
                  </AppText>
                ) : null}
              </View>
            </View>

            <View style={styles.actions}>
              {canSend ? (
                <Button
                  icon={PenSquare}
                  label={CONTACT_WRITE_LABEL}
                  onPress={() =>
                    navigation.navigate("Compose", {
                      accountId,
                      draft: newDraft(account, { to: formatAddresses([address]) }),
                    })
                  }
                />
              ) : null}
              <Button
                variant="outline"
                icon={SearchIcon}
                label={CONTACT_ALL_MESSAGES_LABEL}
                disabled={searchQueryText === null}
                onPress={() => {
                  if (!searchQueryText) return;
                  navigation.navigate("Search", { accountId, folder: targetFolder, query: searchQueryText });
                }}
              />
            </View>

            {showSkeleton ? (
              <View accessible aria-busy aria-label={CONTACT_LOADING_LABEL} style={styles.skeleton}>
                <Skeleton style={styles.skeletonRow} />
                <Skeleton style={styles.skeletonRow} />
                <Skeleton style={styles.skeletonRow} />
                <Skeleton style={styles.skeletonRow} />
              </View>
            ) : null}

            {recentMessages.length > 0 ? (
              <View style={styles.section}>
                <SectionHeader title={CONTACT_RECENT_TITLE} />
                {recentMessages.map((item, index) => (
                  <Fragment key={`${item.folder}\0${item.uid}`}>
                    {index > 0 ? <Separator /> : null}
                    <ListItem
                      title={item.subject || CONTACT_EMPTY_SUBJECT}
                      subtitle={folderNameOf(item.folder)}
                      meta={listDate(item.date)}
                      onPress={() => navigation.navigate("Message", { accountId, folder: item.folder, uid: item.uid })}
                    />
                  </Fragment>
                ))}
              </View>
            ) : null}

            {fileMessages.length > 0 ? (
              <View style={styles.section}>
                <SectionHeader title={CONTACT_ATTACHMENTS_TITLE} />
                {fileMessages.map((item, index) => (
                  <Fragment key={`${item.folder}\0${item.uid}`}>
                    {index > 0 ? <Separator /> : null}
                    <ListItem
                      title={item.subject || CONTACT_EMPTY_SUBJECT}
                      meta={listDate(item.date)}
                      leading={<Paperclip size={18} color={colors.textMuted} />}
                      onPress={() => navigation.navigate("Message", { accountId, folder: item.folder, uid: item.uid })}
                    />
                  </Fragment>
                ))}
              </View>
            ) : null}

            {colleagues.length > 0 ? (
              <View style={styles.section}>
                <SectionHeader title={CONTACT_SAME_COMPANY_TITLE} />
                {colleagues.map((person, index) => {
                  const personName = displayName(person);
                  return (
                    <Fragment key={person.address.toLowerCase()}>
                      {index > 0 ? <Separator /> : null}
                      <ListItem
                        title={personName}
                        subtitle={person.name && person.name !== person.address ? person.address : undefined}
                        leading={<RowAvatar name={personName} seed={person.address} />}
                        onPress={() => navigation.push("Contact", { accountId, folder, address: person })}
                      />
                    </Fragment>
                  );
                })}
              </View>
            ) : null}

            {anyError ? (
              <View style={styles.error}>
                <AppText variant="muted" style={styles.errorText}>
                  {CONTACT_LOAD_ERROR}
                </AppText>
                <Button
                  variant="secondary"
                  size="sm"
                  icon={RefreshCw}
                  label={CONTACT_RETRY_LABEL}
                  onPress={retryFailed}
                />
              </View>
            ) : null}

            {showEmpty ? <EmptyState icon={MailOpen} title={CONTACT_EMPTY_MESSAGE} /> : null}
          </ScrollView>
        </Card>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  card: { padding: 0, overflow: "hidden" },
  scroll: { paddingBottom: 16, gap: 8 },
  header: { flexDirection: "row", alignItems: "center", gap: 14, paddingHorizontal: 16, paddingTop: 16 },
  identity: { flex: 1, gap: 2 },
  name: { fontSize: 18, lineHeight: 24 },
  actions: { flexDirection: "row", flexWrap: "wrap", gap: 8, paddingHorizontal: 16, paddingTop: 8, paddingBottom: 4 },
  skeleton: { padding: 16, gap: 12 },
  skeletonRow: { height: 44 },
  section: { paddingTop: 8 },
  error: { alignItems: "flex-start", gap: 6, paddingHorizontal: 16, paddingTop: 12 },
  errorText: { fontSize: 13 },
});
