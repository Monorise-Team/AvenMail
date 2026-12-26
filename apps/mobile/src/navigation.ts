import type { Draft } from "@aven/client/display";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";

export interface MessageRef {
  accountId: string;
  /** Ścieżka folderu na serwerze poczty, np. `INBOX`. */
  folder: string;
  uid: number;
}

export interface ComposeParams {
  accountId: string;
  draft: Draft;
  /** Wiadomość wróciła po „Wyślij”, a jej treści nie ma w wersjach roboczych. */
  unsaved?: boolean;
  /** Wróciła, bo ktoś cofnął wysłanie. */
  undone?: boolean;
  /** Powód, dla którego nie wyszła. */
  problem?: string;
}

/** Ekrany na stosie: zakładki, a nad nimi otwarta wiadomość, pisanie, dodawanie skrzynki i nazwa folderu. */
export type RootStackParams = {
  Tabs: undefined;
  Message: MessageRef;
  Search: { accountId: string; folder: string };
  Compose: ComposeParams;
  AddAccount: undefined;
  /** Nazwa nowego folderu w `parent` albo zmienianego `folder`. */
  FolderName: { accountId: string } & ({ parent: string | null } | { folder: string });
};

export type RootNavigation = NativeStackNavigationProp<RootStackParams>;
