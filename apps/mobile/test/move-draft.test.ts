import { ApiError } from "@aven/client";
import type { Draft } from "@aven/client/display";
import type { DraftRequest, DraftResult, MessageRef } from "@aven/contracts";
import { describe, expect, it, vi } from "vitest";
import { LEFTOVER_DRAFT_WARNING, moveDraft, needsDraftMove } from "../src/move-draft";

const toFile = (content: Uint8Array, name: string, type: string): Blob =>
  ({ name, type, size: content.length, bytes: () => Promise.resolve(content) }) as unknown as Blob;

const baseDraft = (overrides: Partial<Draft> = {}): Draft => ({
  to: "ewa@klient.test",
  cc: "",
  bcc: "",
  subject: "Oferta",
  text: "Dzień dobry\n\nAnna Nowak",
  attachments: [],
  saved: { folder: "Drafts", uid: 4 },
  ...overrides,
});

const savedResult: DraftResult = {
  folder: "Robocze",
  uid: 9,
  attachments: [
    { id: "10", filename: "a.pdf", contentType: "application/pdf", size: 3, inline: false },
    { id: "11", filename: "b.txt", contentType: "text/plain", size: 2, inline: false },
  ],
};

describe("przenoszenie wersji roboczej między skrzynkami", () => {
  it("rozpoznaje, kiedy zmiana skrzynki wymaga przeniesienia na serwerze", () => {
    expect(needsDraftMove(baseDraft({ saved: undefined }))).toBe(false);
    expect(needsDraftMove(baseDraft())).toBe(true);
    expect(
      needsDraftMove(
        baseDraft({
          saved: undefined,
          attachments: [{ name: "a.pdf", size: 3, ref: { folder: "Drafts", uid: 4, id: "1" } }],
        }),
      ),
    ).toBe(true);
  });

  it("pobiera pliki po kolei, zapisuje bez replaces i dopiero na końcu usuwa starą wersję", async () => {
    const order: string[] = [];
    const oldSaved: MessageRef = { folder: "Drafts", uid: 4 };
    const draft = baseDraft({
      saved: oldSaved,
      attachments: [
        { name: "a.pdf", size: 3, ref: { ...oldSaved, id: "1" } },
        { name: "b.txt", size: 2, ref: { ...oldSaved, id: "2" } },
      ],
    });
    const download = vi.fn(async (ref: { id: string }) => {
      order.push(`download:${ref.id}:start`);
      await Promise.resolve();
      order.push(`download:${ref.id}:end`);
      return new Uint8Array(ref.id === "1" ? [1, 2, 3] : [4, 5]).buffer;
    });
    const saveDraft = vi.fn(async (input: DraftRequest, files: Blob[]) => {
      order.push("save");
      expect(input.replaces).toBeUndefined();
      expect(input.attachments).toEqual([]);
      expect(input.text).toBe("Dzień dobry\n\nBiuro Acme");
      expect(files).toHaveLength(2);
      expect(files[0]).toMatchObject({ name: "a.pdf", type: "application/pdf", size: 3 });
      expect(files[1]).toMatchObject({ name: "b.txt", type: "text/plain", size: 2 });
      return savedResult;
    });
    const deleteDraft = vi.fn(async (ref: MessageRef) => {
      order.push("delete");
      expect(ref).toEqual(oldSaved);
    });

    const result = await moveDraft({
      draft,
      previousAccount: { signature: "<p>Anna Nowak</p>" },
      nextAccount: { signature: "<p>Biuro Acme</p>" },
      download,
      saveDraft,
      deleteDraft,
      toFile,
      describeError: () => "Błąd",
    });

    expect(order).toEqual([
      "download:1:start",
      "download:1:end",
      "download:2:start",
      "download:2:end",
      "save",
      "delete",
    ]);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.warning).toBeUndefined();
    expect(result.draft.saved).toEqual({ folder: "Robocze", uid: 9 });
    // Miniatura po przeniesieniu nie może sięgać do starej ani nowej skrzynki pod starym odwołaniem
    expect(result.draft.attachments[0]?.origin).toMatchObject({ name: "a.pdf", size: 3 });
    expect(result.draft.attachments[1]?.origin).toMatchObject({ name: "b.txt", size: 2 });
  });

  it("nie zmienia treści HTML z komputera i nie usuwa starej wersji po błędzie zapisu", async () => {
    const deleteDraft = vi.fn();
    const result = await moveDraft({
      draft: baseDraft({ html: "<p>Treść <b>HTML</b></p>" }),
      previousAccount: { signature: "<p>Anna Nowak</p>" },
      nextAccount: { signature: "<p>Biuro Acme</p>" },
      download: vi.fn(),
      saveDraft: vi.fn(async (input) => {
        expect(input.html).toBe("<p>Treść <b>HTML</b></p>");
        throw new Error("boom");
      }),
      deleteDraft,
      toFile,
      describeError: () => "Nie udało się zapisać",
    });

    expect(result).toEqual({ ok: false, error: "Nie udało się zapisać" });
    expect(deleteDraft).not.toHaveBeenCalled();
  });

  it("traktuje NOT_FOUND przy usuwaniu jako sukces, a inny błąd zgłasza jako ostrzeżenie", async () => {
    const params = {
      draft: baseDraft(),
      previousAccount: { signature: "<p>Anna Nowak</p>" },
      nextAccount: { signature: "<p>Biuro Acme</p>" },
      download: vi.fn(),
      saveDraft: vi.fn(async () => ({ folder: "Robocze", uid: 9, attachments: [] })),
      toFile,
      describeError: () => "Błąd",
    };

    const gone = await moveDraft({
      ...params,
      deleteDraft: vi.fn(async () => {
        throw new ApiError(404, { code: "NOT_FOUND", message: "Brak", details: [] });
      }),
    });
    expect(gone.ok).toBe(true);
    if (gone.ok) expect(gone.warning).toBeUndefined();

    const leftover = await moveDraft({
      ...params,
      deleteDraft: vi.fn(async () => {
        throw new Error("timeout");
      }),
    });
    expect(leftover.ok).toBe(true);
    if (leftover.ok) expect(leftover.warning).toBe(LEFTOVER_DRAFT_WARNING);
  });
});
