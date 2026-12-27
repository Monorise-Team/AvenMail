import type { Message } from "@aven/client";
import { isUnsubscribeRefused, UNSUBSCRIBED_MESSAGE, unsubscribeSteps } from "@aven/client/display";
import { Button } from "@monorise-team/mobile/ui";
import { useCallback } from "react";
import { Alert, Linking, StyleSheet } from "react-native";
import { describeError } from "../api";
import type { MessageRef } from "../navigation";
import { useUnsubscribe } from "../queries";

export interface UnsubscribeTarget {
  ref: MessageRef;
  unsubscribe: Message["unsubscribe"];
  canSend: boolean;
  /** Nazwa nadawcy, gdy pytanie otwiera się spoza jego wiadomości. */
  name?: string;
  onLeft?: () => void;
}

/** Rozmowa o wypisaniu się z jednej listy. Nic nie wychodzi do nadawcy, zanim osoba nie potwierdzi. */
export function useAskToUnsubscribe() {
  const run = useUnsubscribe();
  const { mutate } = run;

  const ask = useCallback(
    (target: UnsubscribeTarget) => {
      const steps = unsubscribeSteps({ unsubscribe: target.unsubscribe }, target.canSend);
      if (steps.length === 0) return;
      const title = target.name ? `Wypisać się z listy „${target.name}”?` : "Wypisać się z tej listy?";

      const prompt = (index: number, problem?: string) => {
        const step = steps[index]!;
        Alert.alert(title, problem ? `${problem} ${step.question}` : step.question, [
          { text: "Anuluj", style: "cancel" },
          {
            text: step.confirmLabel,
            onPress: () => {
              if (step.type === "page") {
                // Otwarcie strony nadawcy nie oznacza, że osoba zdążyła się wypisać
                void Linking.openURL(step.url).catch(() => null);
                return;
              }
              mutate(
                { ref: target.ref, step },
                {
                  onSuccess: () => {
                    target.onLeft?.();
                    Alert.alert("Wypisano z listy", UNSUBSCRIBED_MESSAGE);
                  },
                  onError: (error) => {
                    if (isUnsubscribeRefused(error) && index + 1 < steps.length) {
                      prompt(index + 1, describeError(error));
                    } else {
                      Alert.alert("Nie udało się wypisać", describeError(error));
                    }
                  },
                },
              );
            },
          },
        ]);
      };

      prompt(0);
    },
    [mutate],
  );

  return {
    ask,
    busy: run.isPending,
    busyRef: run.isPending ? run.variables.ref : null,
  };
}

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
  const { ask, busy } = useAskToUnsubscribe();
  if (unsubscribeSteps(message, canSend).length === 0) return null;
  return (
    <Button
      label="Wypisz się"
      variant="outline"
      size="sm"
      busy={busy}
      onPress={() => ask({ ref: messageRef, unsubscribe: message.unsubscribe, canSend })}
      style={styles.button}
    />
  );
}

const styles = StyleSheet.create({
  button: { alignSelf: "flex-start", marginTop: 8 },
});
