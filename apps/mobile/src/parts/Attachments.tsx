import { ApiError } from "@aven/client";
import {
  attachmentsLabel,
  FILE_COLORS,
  fileDetails,
  fileKind,
  formatSize,
  pictureThumbnails,
  type FileKind,
  type MailFile,
} from "@aven/client/display";
import { AppText, useMobileTheme, type IconComponent } from "@monorise-team/mobile/ui";
import { resolveColors, withAlpha } from "@monorise-team/tokens";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import File from "lucide-react-native/icons/file";
import FileArchive from "lucide-react-native/icons/file-archive";
import FileImage from "lucide-react-native/icons/file-image";
import FileSpreadsheet from "lucide-react-native/icons/file-spreadsheet";
import FileText from "lucide-react-native/icons/file-text";
import FileType from "lucide-react-native/icons/file-type";
import Film from "lucide-react-native/icons/film";
import Mail from "lucide-react-native/icons/mail";
import Music from "lucide-react-native/icons/music";
import Presentation from "lucide-react-native/icons/presentation";
import X from "lucide-react-native/icons/x";
import { useMemo, useState } from "react";
import { ActivityIndicator, Alert, Image, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { describeError } from "../api";
import { openFile, pictureUri } from "../files";
import { fileQuery } from "../queries";

const ICONS: Record<FileKind, IconComponent> = {
  image: FileImage,
  pdf: FileText,
  text: FileText,
  document: FileType,
  sheet: FileSpreadsheet,
  slides: Presentation,
  archive: FileArchive,
  audio: Music,
  video: Film,
  message: Mail,
  other: File,
};

/** Miniatury jednej wiadomości pobierają się same tylko do tej wielkości, bo telefon często ma limit danych. */
const THUMBNAILS_LIMIT = 10 * 1024 * 1024;

/** Ikona rodzaju pliku w jego kolorze. */
export function FileKindIcon({ file, size = 44, iconSize = 22 }: { file: MailFile; size?: number; iconSize?: number }) {
  const { mode, radius } = useMobileTheme();
  const kind = fileKind(file);
  const Icon = ICONS[kind];
  const color = resolveColors(mode)[FILE_COLORS[kind]]!;
  return (
    <View
      style={[
        styles.icon,
        { width: size, height: size, borderRadius: radius.row, backgroundColor: withAlpha(color, 0.16) },
      ]}
    >
      <Icon size={iconSize} color={color} />
    </View>
  );
}

/** Otwiera załącznik w podglądzie telefonu i pokazuje błąd, gdy się nie uda. */
export function useOpenFile() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ accountId, file }: { accountId: string; file: MailFile }) =>
      openFile(file, await queryClient.fetchQuery(fileQuery(accountId, file))),
    onSuccess: (result) => {
      if (result === "no-app") Alert.alert("Nie ma czym otworzyć pliku", "Zainstaluj aplikację, która go obsługuje.");
    },
    onError: (error) =>
      Alert.alert(
        "Nie udało się otworzyć załącznika",
        error instanceof ApiError ? describeError(error) : "Sprawdź, czy w telefonie jest wolne miejsce.",
      ),
  });
}

/** Miniatura zdjęcia, a dla innych plików i do czasu pobrania ikona rodzaju. */
function Thumbnail({ accountId, file, enabled }: { accountId: string; file: MailFile; enabled: boolean }) {
  const [broken, setBroken] = useState(false);
  const { data } = useQuery({ ...fileQuery(accountId, file), enabled });
  const uri = useMemo(() => (enabled && data ? pictureUri(file, data) : null), [enabled, data, file]);
  if (uri && !broken) {
    return (
      <Image
        source={{ uri }}
        // Android zmniejsza zdjęcie już przy odczycie, więc kilka dużych nie zajmie całej pamięci
        resizeMethod="resize"
        resizeMode="cover"
        style={StyleSheet.absoluteFill}
        onError={() => setBroken(true)}
      />
    );
  }
  return <FileKindIcon file={file} />;
}

export interface AttachmentsProps {
  accountId: string;
  files: readonly MailFile[];
  disabled?: boolean;
  /** Odstęp od brzegu karty. */
  inset?: number;
  /** Krzyżyk odpina plik od pisanej wiadomości; dostaje numer pliku na liście. */
  onRemove?: (index: number) => void;
}

/** Pliki przy wiadomości: kafelki z miniaturą albo ikoną. Dotknięcie otwiera plik w podglądzie telefonu. */
export function Attachments({ accountId, files, disabled = false, inset = 0, onRemove }: AttachmentsProps) {
  const { colors, radius } = useMobileTheme();
  const { mutate, isPending, variables } = useOpenFile();
  if (files.length === 0) return null;
  const thumbnails = pictureThumbnails(files, THUMBNAILS_LIMIT);
  const size = formatSize(files.reduce((sum, file) => sum + file.size, 0));
  return (
    <View style={[styles.section, { paddingBottom: inset }]}>
      <AppText variant="muted" style={{ paddingHorizontal: inset }}>
        {attachmentsLabel(files.length)}, {size}
      </AppText>
      <ScrollView
        horizontal
        style={styles.row}
        contentContainerStyle={[styles.list, { paddingHorizontal: inset }]}
        showsHorizontalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        role="list"
        aria-label="Załączniki"
      >
        {files.map((file, index) => {
          const busy = isPending && variables.file.key === file.key;
          return (
            <View key={file.key}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Otwórz ${file.name}, ${formatSize(file.size)}`}
                accessibilityState={{ busy, disabled: isPending || disabled }}
                disabled={isPending || disabled}
                onPress={() => mutate({ accountId, file })}
                style={({ pressed }) => [
                  styles.tile,
                  {
                    borderRadius: radius.row,
                    borderColor: colors.border,
                    backgroundColor: pressed ? colors.pressed : colors.control,
                  },
                ]}
              >
                <View style={[styles.preview, onRemove && styles.lowPreview]}>
                  <Thumbnail accountId={accountId} file={file} enabled={thumbnails.has(file.key)} />
                  {busy ? (
                    <View style={[styles.busy, { backgroundColor: colors.screen }]}>
                      <ActivityIndicator size={20} color={colors.textMuted} />
                    </View>
                  ) : null}
                </View>
                <View style={styles.caption}>
                  <AppText variant="secondary" numberOfLines={1}>
                    {file.name}
                  </AppText>
                  <AppText variant="muted" numberOfLines={1}>
                    {fileDetails(file)}
                  </AppText>
                </View>
              </Pressable>
              {onRemove ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Usuń załącznik ${file.name}`}
                  accessibilityState={{ disabled }}
                  disabled={disabled}
                  hitSlop={8}
                  onPress={() => onRemove(index)}
                  style={({ pressed }) => [
                    styles.remove,
                    { backgroundColor: pressed ? colors.pressed : colors.screen, borderColor: colors.border },
                  ]}
                >
                  <X size={16} color={colors.text} />
                </Pressable>
              ) : null}
            </View>
          );
        })}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: 8 },
  row: { flexGrow: 0 },
  list: { gap: 8 },
  tile: { width: 136, overflow: "hidden", borderWidth: 1 },
  preview: { height: 84, alignItems: "center", justifyContent: "center", overflow: "hidden" },
  // Przy pisaniu klawiatura zabiera pół ekranu, więc miejsce należy się treści
  lowPreview: { height: 60 },
  icon: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  busy: { ...StyleSheet.absoluteFill, alignItems: "center", justifyContent: "center", opacity: 0.8 },
  caption: { paddingHorizontal: 10, paddingVertical: 6 },
  remove: {
    position: "absolute",
    top: 6,
    right: 6,
    width: 28,
    height: 28,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 14,
    borderWidth: 1,
  },
});
