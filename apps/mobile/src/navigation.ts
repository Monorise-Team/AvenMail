import type { Draft } from "@aven/client/display";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";

export interface MessageRef {
  accountId: string;
  /** Ścieżka folderu na serwerze poczty, np. `INBOX`. */
  folder: string;
  uid: number;
}

/** Ekrany na stosie: zakładki, a nad nimi otwarta wiadomość, pisanie i dodawanie skrzynki. */
export type RootStackParams = {
  Tabs: undefined;
  Message: MessageRef;
  Search: { accountId: string; folder: string };
  Compose: { accountId: string; draft: Draft };
  AddAccount: undefined;
};

export type RootNavigation = NativeStackNavigationProp<RootStackParams>;
