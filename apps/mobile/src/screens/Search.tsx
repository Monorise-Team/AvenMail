import {
  ALL_MAILBOXES_LABEL,
  ALL_MAILBOXES_SEARCH,
  folderLabel,
  insertSearchCondition,
  normalizeSearch,
  SEARCH_CONDITIONS,
  SEARCH_EMPTY_DESCRIPTION,
  SEARCH_EMPTY_TITLE,
  SEARCH_MAX_LENGTH,
  searchCountLabel,
  searchPlaceholder,
} from "@aven/client/display";
import { AppText, Card, Screen, ScreenHeader, Separator, TextField, useMobileTheme } from "@monorise-team/mobile/ui";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import SearchX from "lucide-react-native/icons/search-x";
import { useMemo, useRef, useState, type ComponentRef } from "react";
import { Platform, Pressable, ScrollView, StyleSheet, View, type TextInput } from "react-native";
import { useAppState } from "../app-state";
import type { RootStackParams } from "../navigation";
import { MessageList } from "../parts/MessageList";
import { SelectionBar, SelectionHeader } from "../parts/SelectionControls";
import { useAccounts, useAllMessages, useFolder, useSearch } from "../queries";
import { useSelection } from "../use-selection";

const NO_IDS: readonly string[] = [];

/** Wyszukiwanie wiadomości w otwartym folderze albo we wszystkich skrzynkach; wyniki żyją tylko w pamięci (ADR-0124). */
export function Search({ route, navigation }: NativeStackScreenProps<RootStackParams, "Search">) {
  const { accountId, folder: path, query: initialQuery } = route.params;
  const all = accountId === null;
  const { colors, gap } = useMobileTheme();
  const { preferences } = useAppState();
  const { data: allAccounts = [] } = useAccounts();
  const accountIds = useMemo(
    () => (all ? allAccounts.map((item) => item.id) : [accountId]),
    [all, allAccounts, accountId],
  );
  const folder = useFolder(all ? undefined : accountId, path);
  const folderName = folder ? folderLabel(folder) : path === "INBOX" ? "Odebrane" : path;
  const subtitle = all ? ALL_MAILBOXES_LABEL : folderName;
  const placeholder = all ? ALL_MAILBOXES_SEARCH : searchPlaceholder(folderName);
  const inputRef = useRef<ComponentRef<typeof TextInput>>(null);
  const initialSubmitted = initialQuery ? normalizeSearch(initialQuery) : null;
  const [input, setInput] = useState(initialQuery ?? "");
  const [submitted, setSubmitted] = useState<string | null>(initialSubmitted);
  const ownSearch = useSearch(all ? "" : accountId, path, all ? null : submitted);
  const sharedSearch = useAllMessages(all ? accountIds : NO_IDS, submitted, all && submitted !== null);
  const search = all ? sharedSearch : ownSearch;
  const selection = useSelection(`${all ? `all:${accountIds.join(",")}` : accountId}:${path}:${submitted}`);

  const submit = () => {
    const normalized = normalizeSearch(input);
    if (!normalized) return;
    if (normalized === submitted) void search.refetch();
    else setSubmitted(normalized);
  };

  return (
    <Screen>
      <View style={[styles.fill, { padding: gap, gap }]}>
        {selection.active ? (
          <SelectionHeader accountIds={accountIds} folder={path} selection={selection} query={submitted} />
        ) : (
          <ScreenHeader title="Szukaj" subtitle={subtitle} onBack={() => navigation.goBack()} />
        )}
        <Card fill>
          <View style={styles.field}>
            <TextField
              ref={inputRef}
              label={placeholder}
              placeholder={placeholder}
              autoFocus={initialSubmitted === null}
              returnKeyType="search"
              autoCorrect={false}
              autoCapitalize="none"
              autoComplete="off"
              clearButtonMode="while-editing"
              maxLength={SEARCH_MAX_LENGTH}
              value={input}
              onChangeText={(text) => {
                setInput(text);
                if (text.trim() === "") setSubmitted(null);
              }}
              onSubmitEditing={submit}
            />
          </View>
          <Separator />
          {submitted === null ? (
            <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.hints}>
              <AppText variant="heading" style={styles.hintsTitle}>
                Szukaj z warunkami
              </AppText>
              <AppText variant="muted" style={styles.hintsLead}>
                Wpisz co najmniej dwa znaki albo dotknij warunku, żeby wstawić go do pola.
              </AppText>
              {SEARCH_CONDITIONS.map((condition, index) => (
                <View key={condition.label}>
                  {index > 0 ? <Separator /> : null}
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`${condition.label} ${condition.description}`}
                    onPress={() => {
                      setInput((current) => insertSearchCondition(current, condition));
                      inputRef.current?.focus();
                    }}
                    style={({ pressed }) => [styles.hintRow, pressed && { backgroundColor: colors.pressed }]}
                  >
                    <AppText style={[styles.hintLabel, { color: colors.text }]}>{condition.label}</AppText>
                    <AppText variant="muted" style={styles.hintDesc}>
                      {condition.description}
                    </AppText>
                  </Pressable>
                </View>
              ))}
            </ScrollView>
          ) : (
            <MessageList
              key={submitted}
              accountIds={accountIds}
              folder={path}
              threads={search.threads}
              mailboxes={all ? allAccounts : undefined}
              failed={all ? sharedSearch.failed : undefined}
              error={search.error}
              isError={search.isError}
              hasNextPage={search.hasNextPage}
              isFetchingNextPage={search.isFetchingNextPage}
              fetchNextPage={search.fetchNextPage}
              onRefresh={all ? sharedSearch.refresh : undefined}
              emptyIcon={SearchX}
              emptyTitle={SEARCH_EMPTY_TITLE}
              emptyDescription={SEARCH_EMPTY_DESCRIPTION}
              grouping={preferences.listGrouping === "date" ? "date" : "none"}
              starredFirst={false}
              selection={selection}
              keyboardShouldPersistTaps="handled"
              header={
                search.threads !== null && !search.isError && search.threads.length > 0 ? (
                  <AppText variant="muted" accessibilityLiveRegion="polite" style={styles.count}>
                    {searchCountLabel(search.total)}
                  </AppText>
                ) : undefined
              }
            />
          )}
        </Card>
        {selection.active ? <SelectionBar accountIds={accountIds} folder={path} selection={selection} /> : null}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  field: { padding: 12 },
  count: { paddingHorizontal: 16, paddingTop: 12, paddingBottom: 4 },
  hints: { paddingHorizontal: 16, paddingVertical: 12 },
  hintsTitle: { marginBottom: 4 },
  hintsLead: { marginBottom: 12 },
  hintRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    paddingVertical: 10,
    paddingHorizontal: 4,
  },
  hintLabel: { fontFamily: Platform.select({ ios: "Menlo", android: "monospace" }), fontSize: 13 },
  hintDesc: { flex: 1, textAlign: "right" },
});
