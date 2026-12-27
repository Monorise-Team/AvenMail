import type { Draft } from "@aven/client/display";
import type { Address } from "@aven/contracts";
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
  /** Odpowiedź albo przekazanie dalej zawsze wychodzą ze skrzynki oryginału. */
  reply?: boolean;
}

/** Ekrany na stosie: zakładki, a nad nimi otwarta wiadomość, karta kontaktu, szukanie, pisanie i foldery. */
export type RootStackParams = {
  Tabs: undefined;
  Message: MessageRef;
  Contact: { accountId: string; folder: string; address: Address };
  Search: { accountId: string | null; folder: string; query?: string };
  Files: { accountId: string | null };
  Newsletters: { accountId: string | null };
  Compose: ComposeParams;
  AddAccount: undefined;
  /** Ustawienia połączenia, nazwa nadawcy, podpis i odłączanie; `companySignature` wstawia podpis firmowy bez zapisu. */
  Mailbox: { accountId: string; companySignature?: boolean };
  /** Nadawcy, od których obrazy z internetu widać od razu. */
  TrustedSenders: undefined;
  /** Nazwa nowego folderu w `parent` albo zmienianego `folder`. */
  FolderName: { accountId: string } & ({ parent: string | null } | { folder: string });
};

export type RootNavigation = NativeStackNavigationProp<RootStackParams>;
