import { rowNumber, type Thread } from "@aven/client/display";
import type { MessageSummary } from "@aven/contracts";
import { describe, expect, it } from "vitest";
import { flagChoices, isSelected, selectedUids, selectionMailbox, splitRemoval, toggleThread } from "../src/selection";

const thread = (...messages: Pick<MessageSummary, "uid" | "seen" | "flagged">[]): Thread =>
  ({ latest: messages[0], messages }) as unknown as Thread;
const message = (uid: number, seen = true, flagged = false) => ({ uid, seen, flagged });

describe("zaznaczanie na liście", () => {
  const invoice = thread(message(12), message(9));
  const offer = thread(message(11));

  it("obejmuje wszystkie wiadomości rozmowy i odznacza ją drugim dotknięciem", () => {
    const both = toggleThread(toggleThread([], invoice), offer);
    expect([...selectedUids(both)]).toEqual([12, 9, 11]);
    expect(toggleThread(both, invoice)).toEqual([offer]);
  });

  it("rozmowa zostaje zaznaczona, gdy w międzyczasie przyszła do niej nowa wiadomość", () => {
    const grown = thread(message(15), message(12), message(9));
    expect(isSelected(selectedUids([invoice]), grown)).toBe(true);
    expect(isSelected(selectedUids([invoice]), offer)).toBe(false);
    expect(toggleThread([invoice], grown)).toEqual([]);
  });

  it("proponuje tylko oznaczenia, które coś zmienią", () => {
    const labels = (...threads: Thread[]) => flagChoices(threads).map(({ label }) => label);
    expect(labels(thread(message(1, false)))).toEqual(["Przeczytane", "Z gwiazdką"]);
    expect(labels(thread(message(1, false)), thread(message(2, true, true)))).toEqual([
      "Przeczytane",
      "Nieprzeczytane",
      "Z gwiazdką",
      "Bez gwiazdki",
    ]);
  });

  it("rozpoznaje wspólną skrzynkę zaznaczonych wierszy i dzieli usuwanie na trwałe oraz do Kosza", () => {
    const ids = ["anna", "biuro"];
    const first = thread(message(rowNumber(0, 1)));
    const second = thread(message(rowNumber(0, 2)));
    const other = thread(message(rowNumber(1, 1)));

    expect(selectionMailbox([], ids)).toBeNull();
    expect(selectionMailbox([first, second], ids)).toBe("anna");
    expect(selectionMailbox([other], ids)).toBe("biuro");
    expect(selectionMailbox([first, other], ids)).toBeNull();

    expect(splitRemoval([rowNumber(0, 1), rowNumber(1, 2), rowNumber(0, 3)], ids, (id) => id === "biuro")).toEqual({
      permanent: [rowNumber(1, 2)],
      movable: [rowNumber(0, 1), rowNumber(0, 3)],
    });
  });
});
