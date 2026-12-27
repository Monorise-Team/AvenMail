import {
  AppText,
  Button,
  Card,
  EmptyState,
  IconButton,
  Screen,
  ScreenHeader,
  Separator,
  useMobileTheme,
} from "@monorise-team/mobile/ui";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import ImageIcon from "lucide-react-native/icons/image";
import ShieldAlert from "lucide-react-native/icons/shield-alert";
import Trash2 from "lucide-react-native/icons/trash-2";
import { Alert, FlatList, StyleSheet, View } from "react-native";
import { describeError } from "../api";
import type { RootStackParams } from "../navigation";
import { ListSkeleton } from "../parts/ListStatus";
import { useClearTrustedSenders, useRemoveTrustedSender, useTrustedSenders } from "../trusted-senders";

/** Nadawcy, od których obrazy z internetu widać od razu. */
export function TrustedSenders({ navigation }: NativeStackScreenProps<RootStackParams, "TrustedSenders">) {
  const { gap } = useMobileTheme();
  const { data: senders, error, isFetching, refetch } = useTrustedSenders();
  const remove = useRemoveTrustedSender();
  const clear = useClearTrustedSenders();
  const askToClear = () =>
    Alert.alert("Wyczyścić listę?", "Obrazy od tych nadawców znowu będą ukryte.", [
      { text: "Anuluj", style: "cancel" },
      { text: "Wyczyść", style: "destructive", onPress: () => clear.mutate() },
    ]);

  return (
    <Screen>
      <View style={[styles.fill, { padding: gap, gap }]}>
        <ScreenHeader title="Zaufani nadawcy" onBack={() => navigation.goBack()} />
        <Card fill>
          {senders ? (
            <FlatList
              data={senders}
              keyExtractor={({ id }) => id}
              contentContainerStyle={senders.length === 0 ? styles.empty : undefined}
              ItemSeparatorComponent={Separator}
              ListHeaderComponent={
                senders.length > 0 ? (
                  <AppText variant="muted" style={styles.note}>
                    Obrazy pokazują się same tylko wtedy, gdy serwer poczty potwierdzi nadawcę.
                  </AppText>
                ) : undefined
              }
              renderItem={({ item: { id, address } }) => (
                <View style={styles.row}>
                  <AppText style={styles.address}>{address}</AppText>
                  <IconButton
                    icon={Trash2}
                    label={`Usuń ${address} z listy`}
                    disabled={remove.isPending && remove.variables === id}
                    onPress={() => remove.mutate(id)}
                  />
                </View>
              )}
              ListEmptyComponent={
                <EmptyState
                  icon={ImageIcon}
                  title="Lista jest pusta"
                  description="Nadawcę dodasz przyciskiem „Zawsze od tego nadawcy” nad wiadomością."
                />
              }
              ListFooterComponent={
                senders.length > 0 ? (
                  <View style={styles.clear}>
                    <Button variant="outline" label="Wyczyść listę" busy={clear.isPending} onPress={askToClear} />
                  </View>
                ) : undefined
              }
            />
          ) : error ? (
            <EmptyState
              icon={ShieldAlert}
              title="Nie udało się pobrać listy"
              description={describeError(error)}
              action={{ label: "Spróbuj ponownie", busy: isFetching, onPress: () => void refetch() }}
            />
          ) : (
            <ListSkeleton label="Wczytywanie zaufanych nadawców" rows={3} />
          )}
        </Card>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  empty: { flexGrow: 1, justifyContent: "center" },
  note: { padding: 16 },
  row: { flexDirection: "row", alignItems: "center", gap: 8, paddingLeft: 16, paddingRight: 6, paddingVertical: 4 },
  address: { flex: 1 },
  clear: { padding: 16 },
});
