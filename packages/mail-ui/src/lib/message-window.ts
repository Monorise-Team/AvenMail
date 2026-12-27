import type { MessageRef } from "@aven/contracts";

/** Wiadomość pokazana sama w osobnym oknie przeglądarki, bez paska bocznego i listy. */
export interface WindowedMessage extends MessageRef {
  accountId: string;
}

const HASH = "#wiadomosc/";
const SIZE = "width=960,height=860";

/** Adres okna ma tylko numery i folder, bo zostaje w historii przeglądarki. */
export const messageWindowHash = ({ accountId, folder, uid }: WindowedMessage): string =>
  `${HASH}${encodeURIComponent(accountId)}/${uid}/${encodeURIComponent(folder)}`;

/** Wiadomość z fragmentu adresu; `null`, gdy to zwykły widok poczty albo uszkodzony adres. */
export function parseMessageWindow(hash: string): WindowedMessage | null {
  if (!hash.startsWith(HASH)) return null;
  const [accountId, number, folder, ...rest] = hash.slice(HASH.length).split("/");
  if (!accountId || !folder || rest.length || !/^[1-9]\d{0,9}$/.test(number ?? "")) return null;
  try {
    return { accountId: decodeURIComponent(accountId), uid: Number(number), folder: decodeURIComponent(folder) };
  } catch {
    return null;
  }
}

/** Otwiera okno, a gdy ta wiadomość już je ma, pokazuje istniejące. `false`, gdy przeglądarka je zablokowała. */
export function openMessageWindow(message: WindowedMessage): boolean {
  const hash = messageWindowHash(message);
  const opened = window.open(`${window.location.pathname}${hash}`, `avenmail${hash}`, `popup,${SIZE}`);
  opened?.focus();
  return opened !== null;
}
