import {
  FOLDER_CHANGE_FAILED,
  folderLabel,
  folderNameProblem,
  folderNodes,
  folderProblem,
  type FolderChange,
} from "@aven/client/display";
import { MAX_FOLDER_NAME } from "@aven/contracts";
import { Banner, Button, Card, Screen, ScreenHeader, useMobileTheme } from "@monorise-team/mobile/ui";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { useState } from "react";
import { KeyboardAvoidingView, StyleSheet, View } from "react-native";
import { useFolderChange } from "../folder-actions";
import type { RootStackParams } from "../navigation";
import { FormField } from "../parts/FormField";
import { useFolders } from "../queries";

/** Nazwa nowego albo zmienianego folderu. Ekran zostaje otwarty, dopóki serwer poczty jej nie przyjmie. */
export function FolderName({ navigation, route }: NativeStackScreenProps<RootStackParams, "FolderName">) {
  const { accountId } = route.params;
  const { gap } = useMobileTheme();
  const { data: folders = [] } = useFolders(accountId);
  const change = useFolderChange(accountId);
  const [renamed] = useState(() => {
    const { params } = route;
    return "folder" in params ? folders.find(({ path }) => path === params.folder) : undefined;
  });
  const parentPath = "parent" in route.params ? route.params.parent : null;
  const parent = renamed
    ? (folderNodes(folders).find(({ folder }) => folder.path === renamed.path)?.parent?.folder ?? null)
    : (folders.find(({ path }) => path === parentPath) ?? null);
  const [name, setName] = useState(renamed?.name ?? "");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const submit = () => {
    const wanted = name.trim();
    if (renamed && wanted === renamed.name) {
      navigation.goBack();
      return;
    }
    const refused = folderNameProblem(folders, wanted, parent, renamed);
    setProblem(refused);
    if (refused) return;
    const next: FolderChange = renamed
      ? { kind: "update", folder: renamed, name: wanted }
      : { kind: "create", name: wanted, parent: parent?.path ?? null };
    setBusy(true);
    change(next).then(
      () => navigation.goBack(),
      (error: unknown) => {
        setBusy(false);
        setProblem(`${FOLDER_CHANGE_FAILED[next.kind]}. ${folderProblem(error)}`);
      },
    );
  };

  return (
    <Screen>
      <KeyboardAvoidingView behavior="padding" style={styles.fill}>
        <View style={[styles.fill, { padding: gap, gap }]}>
          <ScreenHeader
            title={renamed ? "Zmień nazwę folderu" : "Nowy folder"}
            subtitle={parent ? `W folderze ${folderLabel(parent)}` : undefined}
            onBack={() => navigation.goBack()}
          />
          <Card style={styles.form}>
            <FormField
              label="Nazwa folderu"
              placeholder={parent ? undefined : "np. Klienci"}
              autoFocus
              autoCapitalize="sentences"
              autoComplete="off"
              returnKeyType="done"
              maxLength={MAX_FOLDER_NAME}
              value={name}
              onChangeText={(next) => {
                setName(next);
                setProblem(null);
              }}
              onSubmitEditing={submit}
            />
            {problem ? <Banner tone="danger" message={problem} /> : null}
            <Button label={renamed ? "Zapisz" : "Utwórz"} busy={busy} disabled={name.trim() === ""} onPress={submit} />
          </Card>
        </View>
      </KeyboardAvoidingView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  form: { gap: 16 },
});
