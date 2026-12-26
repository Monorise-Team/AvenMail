import type { Message } from "@aven/client";
import { isUnsubscribeRefused, UNSUBSCRIBED_MESSAGE, unsubscribeSteps } from "@aven/client/display";
import { Button } from "@monorise-team/mobile/ui";
import { Alert, Linking, StyleSheet } from "react-native";
import { describeError } from "../api";
import type { MessageRef } from "../navigation";
import { useUnsubscribe } from "../queries";

/** Przycisk przy nadawcy listy mailingowej. Nic nie wychodzi do nadawcy, zanim osoba nie potwierdzi. */
export function Unsubscribe({
  message,
  messageRef,
  canSend,
}: {
  message: Message;
  messageRef: MessageRef;
  canSend: boolean;
}) {
  const run = useUnsubscribe(messageRef);
  const steps = unsubscribeSteps(message, canSend);
  if (steps.length === 0) return null;

  const ask = (index: number, problem?: string) => {
    const step = steps[index]!;
    Alert.alert("Wypisać się z tej listy?", problem ? `${problem} ${step.question}` : step.question, [
      { text: "Anuluj", style: "cancel" },
      {
        text: step.confirmLabel,
        onPress: () => {
          if (step.type === "page") {
            void Linking.openURL(step.url).catch(() => null);
            return;
          }
          run.mutate(step, {
            onSuccess: () => Alert.alert("Wypisano z listy", UNSUBSCRIBED_MESSAGE),
            onError: (error) => {
              if (isUnsubscribeRefused(error) && index + 1 < steps.length) ask(index + 1, describeError(error));
              else Alert.alert("Nie udało się wypisać", describeError(error));
            },
          });
        },
      },
    ]);
  };
  return (
    <Button
      label="Wypisz się"
      variant="outline"
      size="sm"
      busy={run.isPending}
      onPress={() => ask(0)}
      style={styles.button}
    />
  );
}

const styles = StyleSheet.create({
  button: { alignSelf: "flex-start", marginTop: 8 },
});
