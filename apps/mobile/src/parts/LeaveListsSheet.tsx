import { automaticSteps, leaveSenders, newestMessage, type NewsletterSender } from "@aven/client/display";
import { AppText, Button, Sheet, useToast } from "@monorise-team/mobile/ui";
import { useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import { performUnsubscribe } from "../queries";

export interface LeaveListsSheetProps {
  open: boolean;
  senders: readonly NewsletterSender[];
  folder: string;
  canSend: boolean;
  onLeft: (key: string) => void;
  onDone: () => void;
  onClose: () => void;
}

/** Wypisanie z wielu list po jednym potwierdzeniu. Strony nadawcy AvenMail sam nie otwiera. */
export function LeaveListsSheet({ open, senders, folder, canSend, onLeft, onDone, onClose }: LeaveListsSheetProps) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const plan = senders.map((sender) => ({ sender, steps: automaticSteps(sender, canSend) }));
  const automatic = plan.filter(({ steps }) => steps.length > 0);
  const manual = plan.filter(({ steps }) => steps.length === 0);
  const [progress, setProgress] = useState<number | null>(null);
  const stopped = useRef(false);

  const running = progress !== null;
  const description = !automatic.length
    ? "Z tych list wypiszesz się tylko na stronach nadawców."
    : automatic.some(({ steps }) => steps.length > 1)
      ? "AvenMail wyśle prośbę do każdego z tych nadawców, a gdy ktoś ją odrzuci, wyśle mu wiadomość e-mail."
      : "AvenMail wyśle prośbę do każdego z tych nadawców.";

  const run = async () => {
    stopped.current = false;
    const { left, refused } = await leaveSenders({
      plan: automatic,
      perform: (sender, step) =>
        performUnsubscribe({ accountId: sender.accountId, ...newestMessage(sender, folder) }, step),
      onProgress: (current) => setProgress(current),
      onLeft: (sender) => onLeft(sender.key),
      isStopped: () => stopped.current,
    });
    setProgress(null);
    onClose();
    onDone();
    void queryClient.invalidateQueries({ queryKey: ["messages"], refetchType: "none" });
    if (left) {
      toast({
        tone: "success",
        title: `Wypisano z list: ${left}`,
        description: "Nadawcy mogą potrzebować na to kilku dni.",
      });
    }
    if (refused.length) {
      toast({ tone: "warning", title: "Nie udało się wypisać", description: refused.join(", ") });
    }
  };

  return (
    <Sheet
      open={open}
      title="Wypisać się z zaznaczonych list?"
      onClose={() => {
        // W trakcie wysyłania arkusz nie znika, żeby osoba widziała postęp i mogła zatrzymać pętlę
        if (progress === null) onClose();
      }}
    >
      <View style={styles.content}>
        <AppText variant="secondary">{description}</AppText>

        {automatic.length ? (
          <View style={styles.list}>
            {automatic.map(({ sender, steps }) => (
              <View key={sender.key} style={styles.row}>
                <AppText numberOfLines={1} style={styles.senderName}>
                  {sender.name}
                </AppText>
                <AppText variant="muted" style={styles.kind}>
                  {steps[0]!.type === "request" ? "prośba" : "wiadomość e-mail"}
                </AppText>
              </View>
            ))}
          </View>
        ) : null}

        {manual.length ? (
          <View style={styles.manualSection}>
            <AppText variant="muted">
              Te listy mają tylko stronę do wypisania. Otworzysz ją przyciskiem „Wypisz się” przy nadawcy.
            </AppText>
            <View style={styles.list}>
              {manual.map(({ sender }) => (
                <AppText key={sender.key} numberOfLines={1}>
                  {sender.name}
                </AppText>
              ))}
            </View>
          </View>
        ) : null}

        <View style={styles.actions}>
          {automatic.length ? (
            <Button
              variant="primary"
              label={running ? `Wypisywanie ${progress} z ${automatic.length}…` : "Wypisz się"}
              busy={running}
              disabled={running}
              onPress={() => void run()}
            />
          ) : null}
          <Button
            variant="secondary"
            label={running ? "Zatrzymaj" : "Anuluj"}
            onPress={() => {
              if (running) stopped.current = true;
              else onClose();
            }}
          />
        </View>
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: 16, paddingTop: 4, paddingBottom: 16, gap: 12 },
  list: { gap: 6 },
  row: { flexDirection: "row", alignItems: "baseline", justifyContent: "space-between", gap: 12 },
  senderName: { flex: 1 },
  kind: { flexShrink: 0 },
  manualSection: { gap: 6 },
  actions: { gap: 8, paddingTop: 4 },
});
