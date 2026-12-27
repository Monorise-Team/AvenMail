/** Wersje robocze w oknie pisania i w widoku wiadomości. */
import { ApiError, type AvenClient } from "@aven/client";
import { emptyDraft } from "@aven/client/display";
import type { DraftResult, Me, Message, MessageRef } from "@aven/contracts";
import { ThemeProvider, TooltipProvider } from "@monorise-team/ui";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Composer } from "../src/components/Composer.js";
import { MailApp } from "../src/index.js";
import { MailContext } from "../src/lib/context.js";
import type { OutgoingMessage } from "../src/lib/outbox.js";
import { writeContent } from "./editor.js";
import { EWA } from "./person.js";

const me: Me = {
  account: { id: "acc", email: "anna@acme.test" },
  employee: { id: "emp", firstName: "Anna", lastName: "Nowak", fullName: "Anna Nowak", jobTitle: null },
  organization: { id: "org", name: "Acme" },
  capabilities: {
    hasProductAccess: true,
    readMail: true,
    sendMail: true,
    manageMailboxes: true,
    manageTemplates: true,
  },
  apps: { products: [], portal: false },
  support: null,
};

const draftMessage: Message = {
  uid: 10,
  messageId: "<draft-10@acme.test>",
  subject: "Oferta dla Beta",
  from: { name: "Anna Nowak", address: "anna@acme.test" },
  to: [{ name: "Jan", address: "jan@beta.test" }],
  cc: [],
  bcc: [{ name: "Ewa", address: "ewa@acme.test" }],
  replyTo: [],
  date: "2026-12-26T10:00:00.000Z",
  preview: "Dzień dobry",
  seen: true,
  flagged: false,
  answered: false,
  draft: true,
  hasAttachments: false,
  size: 100,
  inReplyTo: null,
  references: [],
  html: null,
  text: "Dzień dobry, oferta",
  attachments: [],
};

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function renderComposer({
  initial = emptyDraft,
  saveDraft = vi.fn<AvenClient["mail"]["saveDraft"]>(),
  deleteDraft = vi.fn<AvenClient["mail"]["deleteDraft"]>(),
  onSend = vi.fn<(message: OutgoingMessage) => void>(),
  onClose = vi.fn(),
  onDraftRemoved = vi.fn<(ref: MessageRef) => void>(),
} = {}) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  queryClient.setQueryData(
    ["folders", "box"],
    [{ path: "Drafts", name: "Drafts", role: "drafts", total: 1, unread: 0, delimiter: "/" }],
  );
  const invalidateSpy = vi.spyOn(queryClient, "invalidateQueries");
  const client = {
    mail: { saveDraft, deleteDraft },
  } as unknown as AvenClient;
  render(
    <ThemeProvider>
      <MailContext value={{ client, platform: "web", saveFile: vi.fn() }}>
        <QueryClientProvider client={queryClient}>
          <TooltipProvider>
            <Composer
              person={EWA}
              account={{ id: "box", email: "anna@acme.test", displayName: "Anna Nowak", signature: null }}
              draft={initial}
              onSend={onSend}
              onClose={onClose}
              onDraftRemoved={onDraftRemoved}
            />
          </TooltipProvider>
        </QueryClientProvider>
      </MailContext>
    </ThemeProvider>,
  );
  return { saveDraft, deleteDraft, onSend, onClose, onDraftRemoved, invalidateSpy };
}

const flush = async () => {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
};

beforeEach(() => {
  window.location.hash = "";
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
});

afterEach(() => {
  vi.useRealTimers();
});

describe("zapisywanie wersji roboczych w Composer", () => {
  it("zapisuje automatycznie po 5 sekundach (30 s dla plików > 1 MB) i pokazuje status", async () => {
    vi.useFakeTimers();
    const pending = deferred<DraftResult>();
    const saveDraft = vi.fn<AvenClient["mail"]["saveDraft"]>().mockReturnValue(pending.promise);
    const { invalidateSpy } = renderComposer({ saveDraft });

    fireEvent.change(screen.getByLabelText("Temat"), { target: { value: "Oferta" } });
    await act(async () => {
      vi.advanceTimersByTime(4_999);
    });
    expect(saveDraft).not.toHaveBeenCalled();

    await act(async () => {
      vi.advanceTimersByTime(1);
    });
    expect(saveDraft).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("status")).toHaveTextContent("Zapisywanie…");

    pending.resolve({ folder: "Drafts", uid: 4, attachments: [] });
    await flush();
    expect(screen.getByRole("status")).toHaveTextContent(/Zapisano w wersjach roboczych, \d{2}:\d{2}/);
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["folders", "box"] });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["messages", "box", "Drafts"] });

    // Duży plik (> 1 MB) wydłuża opóźnienie do 30 sekund
    saveDraft.mockResolvedValue({ folder: "Drafts", uid: 5, attachments: [] });
    const bigFile = new File(["x"], "duzy.pdf", { type: "application/pdf" });
    Object.defineProperty(bigFile, "size", { value: 2 * 1024 * 1024 });
    fireEvent.drop(window, { dataTransfer: { types: ["Files"], items: [{ kind: "file", getAsFile: () => bigFile }] } });
    await act(async () => {
      vi.advanceTimersByTime(29_999);
    });
    expect(saveDraft).toHaveBeenCalledTimes(1);
    await act(async () => {
      vi.advanceTimersByTime(1);
    });
    await flush();
    expect(saveDraft).toHaveBeenCalledTimes(2);
  });

  it("nie nakłada zapisów i uruchamia kolejny po zakończeniu trwającego", async () => {
    vi.useFakeTimers();
    const first = deferred<DraftResult>();
    const second = deferred<DraftResult>();
    const saveDraft = vi
      .fn<AvenClient["mail"]["saveDraft"]>()
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise);
    renderComposer({ saveDraft });

    fireEvent.change(screen.getByLabelText("Temat"), { target: { value: "Pierwsza" } });
    await act(async () => {
      vi.advanceTimersByTime(5_000);
    });
    expect(saveDraft).toHaveBeenCalledTimes(1);

    writeContent(screen.getByLabelText("Treść"), "<p>Dopisek w trakcie</p>");
    await act(async () => {
      vi.advanceTimersByTime(10_000);
    });
    expect(saveDraft).toHaveBeenCalledTimes(1);

    first.resolve({ folder: "Drafts", uid: 1, attachments: [] });
    await flush();
    expect(saveDraft).toHaveBeenCalledTimes(2);
    expect(saveDraft.mock.calls[1]![1]).toMatchObject({
      text: "Dopisek w trakcie",
      replaces: { folder: "Drafts", uid: 1 },
    });

    second.resolve({ folder: "Drafts", uid: 2, attachments: [] });
    await flush();
  });

  it("nieudany autozapis pokazuje błąd, nie blokuje pisania i ponawia się po następnej zmianie", async () => {
    vi.useFakeTimers();
    const saveDraft = vi
      .fn<AvenClient["mail"]["saveDraft"]>()
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce({ folder: "Drafts", uid: 7, attachments: [] });
    renderComposer({ saveDraft });

    fireEvent.change(screen.getByLabelText("Do"), { target: { value: "jan@acme.test" } });
    await act(async () => {
      vi.advanceTimersByTime(5_000);
    });
    await flush();
    expect(screen.getByRole("status")).toHaveTextContent("Nie udało się zapisać wersji roboczej");

    writeContent(screen.getByLabelText("Treść"), "<p>Poprawka</p>");
    await act(async () => {
      vi.advanceTimersByTime(5_000);
    });
    await flush();
    expect(saveDraft).toHaveBeenCalledTimes(2);
    expect(screen.getByRole("status")).toHaveTextContent(/Zapisano w wersjach roboczych/);
  });

  it("zapisuje co 30 sekund, gdy ktoś pisze bez przerwy, i sam ponawia nieudany zapis", async () => {
    vi.useFakeTimers();
    const saveDraft = vi
      .fn<AvenClient["mail"]["saveDraft"]>()
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValue({ folder: "Drafts", uid: 7, attachments: [] });
    renderComposer({ saveDraft });

    const type = async (second: number) => {
      writeContent(screen.getByLabelText("Treść"), `<p>Tekst ${second}</p>`);
      await act(async () => {
        vi.advanceTimersByTime(2_000);
      });
    };
    for (let second = 0; second < 28; second += 2) await type(second);
    expect(saveDraft).not.toHaveBeenCalled();
    await type(28);
    expect(saveDraft).toHaveBeenCalledTimes(1);
    await flush();

    await act(async () => {
      vi.advanceTimersByTime(30_000);
    });
    await flush();
    expect(saveDraft).toHaveBeenCalledTimes(2);
    expect(screen.getByRole("status")).toHaveTextContent(/Zapisano w wersjach roboczych/);
  });

  it("zamknięcie zapisuje zmiany, a przy błędzie zostawia okno otwarte; pustego nie zapisuje", async () => {
    const saveDraft = vi.fn<AvenClient["mail"]["saveDraft"]>();
    const onClose = vi.fn();
    const first = renderComposer({ saveDraft, onClose });
    fireEvent.click(screen.getByRole("button", { name: /Zamknij|Close/i }));
    await flush();
    expect(saveDraft).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalledTimes(1);

    first.onClose.mockReset();
    saveDraft.mockRejectedValueOnce(new ApiError(500, { code: "INTERNAL_ERROR", message: "Błąd", details: [] }));
    writeContent(screen.getByLabelText("Treść"), "<p>Ważna oferta</p>");
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    await flush();
    expect(saveDraft).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole("status")).toHaveTextContent("Nie udało się zapisać wersji roboczej");

    saveDraft.mockResolvedValueOnce({ folder: "Drafts", uid: 3, attachments: [] });
    fireEvent.click(screen.getByRole("button", { name: /Zamknij|Close/i }));
    await flush();
    expect(saveDraft).toHaveBeenCalledTimes(2);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("Odrzuć usuwa zapisaną wersję roboczą i zamyka okno", async () => {
    const deleteDraft = vi.fn<AvenClient["mail"]["deleteDraft"]>().mockResolvedValue(null);
    const onClose = vi.fn();
    renderComposer({
      initial: { ...emptyDraft, subject: "Stary szkic", saved: { folder: "Drafts", uid: 12 } },
      deleteDraft,
      onClose,
    });
    fireEvent.click(screen.getByRole("button", { name: "Odrzuć" }));
    await flush();
    expect(deleteDraft).toHaveBeenCalledWith("box", { folder: "Drafts", uid: 12 });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("Wyślij od razu zamyka okno i oddaje najnowszą wiadomość z UDW po trwającym zapisie", async () => {
    vi.useFakeTimers();
    const saving = deferred<DraftResult>();
    const saveDraft = vi.fn<AvenClient["mail"]["saveDraft"]>().mockReturnValue(saving.promise);
    const onClose = vi.fn();
    const { onSend } = renderComposer({ saveDraft, onClose });

    fireEvent.change(screen.getByLabelText("Do"), { target: { value: "jan@acme.test" } });
    fireEvent.click(screen.getByRole("button", { name: "UDW" }));
    fireEvent.change(screen.getByLabelText("UDW"), { target: { value: "ewa@acme.test" } });
    await act(async () => {
      vi.advanceTimersByTime(5_000);
    });
    expect(saveDraft).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: "Wyślij" }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onSend).toHaveBeenCalledTimes(1);

    saving.resolve({ folder: "Drafts", uid: 21, attachments: [] });
    await expect(onSend.mock.calls[0]![0].prepared).resolves.toMatchObject({
      draft: { to: "jan@acme.test", bcc: "ewa@acme.test", saved: { folder: "Drafts", uid: 21 } },
      unsaved: false,
    });
    await act(async () => {
      vi.advanceTimersByTime(30_000);
    });
    expect(saveDraft).toHaveBeenCalledTimes(1);
  });

  it("bez odbiorcy nie wysyła i mówi, czego brakuje", () => {
    const { onSend, onClose } = renderComposer();
    fireEvent.click(screen.getByRole("button", { name: "Wyślij" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Podaj co najmniej jednego odbiorcę");
    expect(onSend).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });
});

describe("wersje robocze w MailApp i Reader", () => {
  it("pokazuje Pisz dalej zamiast odpowiedzi i blokuje skróty R/A/F", async () => {
    const getMessage = vi
      .fn<AvenClient["mail"]["message"]>()
      .mockResolvedValueOnce(draftMessage)
      .mockRejectedValueOnce(new ApiError(404, { code: "NOT_FOUND", message: "Brak", details: [] }));
    const client = {
      session: { me: async () => me },
      accounts: { list: async () => [{ id: "box", email: "anna@acme.test", displayName: "Anna Nowak" }] },
      mail: {
        folders: async () => [{ path: "Drafts", name: "Drafts", role: "drafts", total: 1, unread: 0, delimiter: "/" }],
        messages: async () => ({ folder: "Drafts", messages: [draftMessage], total: 1, page: 1, pageSize: 50 }),
        message: getMessage,
        saveDraft: vi.fn(),
        deleteDraft: vi.fn(),
        send: vi.fn(),
      },
    } as unknown as AvenClient;

    render(
      <ThemeProvider>
        <MailApp client={client} platform="web" />
      </ThemeProvider>,
    );

    fireEvent.click(await screen.findByText("Oferta dla Beta"));
    expect(await screen.findByRole("button", { name: "Pisz dalej" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Odpowiedz" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Odpowiedz wszystkim" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Przekaż dalej" })).toBeNull();
    expect(screen.getByRole("button", { name: "Ewa <ewa@acme.test>" })).toBeInTheDocument();

    fireEvent.keyDown(window, { key: "r" });
    fireEvent.keyDown(window, { key: "a" });
    fireEvent.keyDown(window, { key: "f" });
    expect(screen.queryByRole("dialog")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Pisz dalej" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByRole("button", { name: "Usuń adres Ewa" })).toBeInTheDocument();
    expect(within(dialog).getByLabelText("Treść")).toHaveTextContent("Dzień dobry, oferta");
  });

  it("wraca do listy bez błędu, gdy otwarta wersja robocza zwraca NOT_FOUND", async () => {
    const client = {
      session: { me: async () => me },
      accounts: { list: async () => [{ id: "box", email: "anna@acme.test", displayName: "Anna Nowak" }] },
      mail: {
        folders: async () => [{ path: "Drafts", name: "Drafts", role: "drafts", total: 1, unread: 0, delimiter: "/" }],
        messages: async () => ({ folder: "Drafts", messages: [draftMessage], total: 1, page: 1, pageSize: 50 }),
        message: async () => {
          throw new ApiError(404, { code: "NOT_FOUND", message: "Nie ma wiadomości", details: [] });
        },
      },
    } as unknown as AvenClient;

    render(
      <ThemeProvider>
        <MailApp client={client} platform="web" />
      </ThemeProvider>,
    );

    fireEvent.click(await screen.findByText("Oferta dla Beta"));
    expect(await screen.findByText("Wybierz wiadomość")).toBeInTheDocument();
    expect(screen.queryByText("Nie udało się otworzyć wiadomości")).toBeNull();
  });
});
