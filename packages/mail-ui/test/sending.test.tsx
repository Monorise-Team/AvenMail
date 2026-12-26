/** Wysyłanie z „Cofnij”: czekanie, powrót do okna pisania i wylogowanie w trakcie. */
import { ApiError, type AvenClient } from "@aven/client";
import type { DraftResult, MailAccount, Me } from "@aven/contracts";
import { ThemeProvider } from "@monorise-team/ui";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MailApp } from "../src/index.js";
import { changePreferences } from "../src/lib/preferences.js";

const anna: Me = {
  account: { id: "acc-1", email: "anna@acme.test" },
  employee: { id: "emp-1", firstName: "Anna", lastName: "Nowak", fullName: "Anna Nowak", jobTitle: null },
  organization: { id: "org-1", name: "Acme" },
  capabilities: { hasProductAccess: true, readMail: true, sendMail: true, manageMailboxes: true },
  apps: { products: ["avenmail"], portal: false },
  support: null,
};

const send = vi.fn<AvenClient["mail"]["send"]>();
const saveDraft = vi.fn<AvenClient["mail"]["saveDraft"]>();
const signOut = vi.fn(async () => null);

/** Fałszywe zegary zatrzymują też czekanie Testing Library, więc między krokami oddajemy głos obietnicom. */
const settle = (ms = 0) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });

async function openApp() {
  const client = {
    session: { me: async () => anna, signOut },
    accounts: { list: async () => [{ id: "box-1", email: "anna@acme.test", displayName: null }] as MailAccount[] },
    mail: {
      folders: async () => [
        { path: "INBOX", name: "INBOX", role: "inbox", total: 0, unread: 0, delimiter: "/" },
        { path: "Drafts", name: "Drafts", role: "drafts", total: 0, unread: 0, delimiter: "/" },
      ],
      messages: async (_: string, folder: string) => ({ folder, messages: [], total: 0, page: 1, pageSize: 50 }),
      send,
      saveDraft,
    },
  } as unknown as AvenClient;
  render(
    <ThemeProvider>
      <MailApp client={client} platform="web" />
    </ThemeProvider>,
  );
  await settle(100);
}

async function writeAndSend(subject: string) {
  fireEvent.click(screen.getByRole("button", { name: "Napisz" }));
  fireEvent.change(screen.getByLabelText("Do"), { target: { value: "jan@acme.test" } });
  fireEvent.change(screen.getByLabelText("Temat"), { target: { value: subject } });
  fireEvent.click(screen.getByRole("button", { name: "Wyślij" }));
  await settle();
}

beforeEach(() => {
  vi.useFakeTimers();
  window.location.hash = "";
  window.localStorage.clear();
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  send.mockReset().mockResolvedValue({ messageId: "<1@acme.test>", savedToSent: true });
  saveDraft.mockReset().mockResolvedValue({ folder: "Drafts", uid: 7, attachments: [] } satisfies DraftResult);
  signOut.mockClear();
});
afterEach(() => vi.useRealTimers());

describe("wysyłanie z możliwością cofnięcia", () => {
  it("wysyła po 5 sekundach, a do tego czasu trzyma wiadomość w wersjach roboczych", async () => {
    await openApp();
    await writeAndSend("Oferta");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(saveDraft).toHaveBeenCalledTimes(1);
    await settle(4_500);
    expect(send).not.toHaveBeenCalled();
    const leaving = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(leaving);
    expect(leaving.defaultPrevented).toBe(true);

    await settle(1_000);
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0]![1]).toMatchObject({ subject: "Oferta", draft: { folder: "Drafts", uid: 7 } });
    expect(screen.getAllByText("Wysłano").length).toBeGreaterThan(0);
  });

  it("Cofnij oddaje tę samą wiadomość do okna pisania i nic nie wysyła", async () => {
    await openApp();
    await writeAndSend("Oferta");
    fireEvent.click(screen.getByRole("button", { name: "Cofnij" }));
    await settle();
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByLabelText("Temat")).toHaveValue("Oferta");
    expect(within(dialog).getByRole("button", { name: "Usuń adres jan@acme.test" })).toBeInTheDocument();
    await settle(30_000);
    expect(send).not.toHaveBeenCalled();
  });

  it("odrzucona przez serwer wraca z powodem, a niezapisana treść zapisuje się przy zamknięciu", async () => {
    saveDraft.mockRejectedValueOnce(new Error("offline"));
    send.mockRejectedValueOnce(new ApiError(502, { code: "MAIL_REJECTED", message: "Odrzucona", details: [] }));
    await openApp();
    await writeAndSend("Oferta");
    await settle(5_500);
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByRole("alert")).toHaveTextContent("Serwer poczty odrzucił wiadomość.");
    expect(within(dialog).getByLabelText("Temat")).toHaveValue("Oferta");

    fireEvent.keyDown(dialog, { key: "Escape" });
    await settle();
    expect(saveDraft).toHaveBeenCalledTimes(2);
    expect(saveDraft.mock.calls[1]![1]).toMatchObject({ subject: "Oferta" });
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("bez czekania wysyła od razu", async () => {
    changePreferences({ undoSeconds: 0 });
    await openApp();
    await writeAndSend("Pilne");
    expect(send).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("button", { name: "Cofnij" })).toBeNull();
  });

  it("wylogowanie najpierw wysyła czekającą wiadomość, a po błędzie zostawia osobę zalogowaną", async () => {
    await openApp();
    send.mockRejectedValueOnce(new ApiError(502, { code: "MAIL_REJECTED", message: "Odrzucona", details: [] }));
    await writeAndSend("Oferta");
    fireEvent.click(screen.getByRole("button", { name: "Wyloguj" }));
    await settle();
    expect(send).toHaveBeenCalledTimes(1);
    expect(signOut).not.toHaveBeenCalled();
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Wyślij" }));
    await settle();
    fireEvent.click(screen.getByRole("button", { name: "Wyloguj" }));
    await settle();
    expect(send).toHaveBeenCalledTimes(2);
    expect(signOut).toHaveBeenCalledTimes(1);
  });
});
