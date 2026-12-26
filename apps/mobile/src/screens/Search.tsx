import {
  folderLabel,
  normalizeSearch,
  SEARCH_EMPTY_DESCRIPTION,
  SEARCH_EMPTY_TITLE,
  SEARCH_MAX_LENGTH,
  searchCountLabel,
  searchPlaceholder,
} from "@aven/client/display";
import {
  AppText,
  Card,
  EmptyState,
  Screen,
  ScreenHeader,
  Separator,
  TextField,
  useMobileTheme,
} from "@monorise-team/mobile/ui";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import SearchIcon from "lucide-react-native/icons/search";
import SearchX from "lucide-react-native/icons/search-x";
import { useState } from "react";
import { StyleSheet, View } from "react-native";
import type { RootStackParams } from "../navigation";
import { MessageList } from "../parts/MessageList";
import { useFolder, useSearch } from "../queries";

/** Wyszukiwanie wiadomości w otwartym folderze; wyniki żyją tylko w pamięci (ADR-0124). */
export function Search({ route, navigation }: NativeStackScreenProps<RootStackParams, "Search">) {
  const { accountId, folder: path } = route.params;
  const { gap } = useMobileTheme();
  const folder = useFolder(accountId, path);
  const folderName = folder ? folderLabel(folder) : path === "INBOX" ? "Odebrane" : path;
  const placeholder = searchPlaceholder(folderName);
  const [input, setInput] = useState("");
  const [submitted, setSubmitted] = useState<string | null>(null);
  const search = useSearch(accountId, path, submitted);

  const submit = () => {
    const normalized = normalizeSearch(input);
    if (!normalized) return;
    if (normalized === submitted) void search.refetch();
    else setSubmitted(normalized);
  };

  return (
    <Screen>
      <View style={[styles.fill, { padding: gap, gap }]}>
        <ScreenHeader title="Szukaj" subtitle={folderName} onBack={() => navigation.goBack()} />
        <Card fill>
          <View style={styles.field}>
            <TextField
              label={placeholder}
              placeholder={placeholder}
              autoFocus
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
            <EmptyState
              icon={SearchIcon}
              title="Szukaj w folderze"
              description="Wpisz co najmniej dwa znaki i zatwierdź na klawiaturze."
            />
          ) : (
            <MessageList
              key={submitted}
              accountId={accountId}
              folder={path}
              messages={search.messages}
              error={search.error}
              isError={search.isError}
              hasNextPage={search.hasNextPage}
              isFetchingNextPage={search.isFetchingNextPage}
              fetchNextPage={search.fetchNextPage}
              emptyIcon={SearchX}
              emptyTitle={SEARCH_EMPTY_TITLE}
              emptyDescription={SEARCH_EMPTY_DESCRIPTION}
              keyboardShouldPersistTaps="handled"
              header={
                search.messages !== null && !search.isError && search.messages.length > 0 ? (
                  <AppText variant="muted" accessibilityLiveRegion="polite" style={styles.count}>
                    {searchCountLabel(search.total)}
                  </AppText>
                ) : undefined
              }
            />
          )}
        </Card>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  field: { padding: 12 },
  count: { paddingHorizontal: 16, paddingTop: 12, paddingBottom: 4 },
});
