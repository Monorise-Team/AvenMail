/** Karta zaproszenia na spotkanie: szczegóły, lista osób, odpowiedź, błąd i brak prawa wysyłania. */
import { ApiError, type AvenClient } from "@aven/client";
import type { Invitation, Message } from "@aven/contracts";
import { ThemeProvider, ToastProvider } from "@monorise-team/ui";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { InvitationCard } from "../src/components/InvitationCard.js";
import { MailContext } from "../src/lib/context.js";

const requestInvitation: Invitation = {
  type: "request",
  title: "Przegląd projektu",
  start: "2026-12-29T09:00:00.000Z",
  end: "2026-12-29T10:00:00.000Z",
  allDay: false,
  location: "Sala A",
  repeats: { every: "week", interval: 1 },
  link: "https://meet.google.com/abc-defg-hij",
  updated: false,
  organizer: { name: "Jan Kowalski", address: "jan@acme.test" },
  attendees: [
    { name: "Anna Nowak", address: "anna@acme.test", status: null, self: true },
    { name: "Ewa Maj", address: "ewa@acme.test", status: "accepted", self: false },
  ],
  attendeeCount: 2,
  answer: null,
  canAnswer: true,
};

const makeMessage = (invitation: Invitation): Message => ({
  uid: 12,
  messageId: "<12@acme.test>",
  inReplyTo: null,
  references: [],
  subject: "Zaproszenie: Przegląd projektu",
  from: { name: "Jan Kowalski", address: "jan@acme.test" },
  to: [{ name: "Anna Nowak", address: "anna@acme.test" }],
  cc: [],
  bcc: [],
  replyTo: [],
  date: "2026-12-27T09:00:00.000Z",
  seen: true,
  flagged: false,
  answered: false,
  draft: false,
  hasAttachments: false,
  preview: null,
  size: 200,
  html: null,
  text: null,
  attachments: [],
  invitation,
});

const answerInvitation = vi.fn<AvenClient["mail"]["answerInvitation"]>();

function renderCard(invitation: Invitation = requestInvitation, canSend = true) {
  const queryClient = new QueryClient();
  const messageKey = ["message", "box", "INBOX", 12];
  queryClient.setQueryData(messageKey, makeMessage(invitation));
  const invalidateSpy = vi.spyOn(queryClient, "invalidateQueries");
  const client = { mail: { answerInvitation } } as unknown as AvenClient;
  render(
    <ThemeProvider>
      <ToastProvider>
        <QueryClientProvider client={queryClient}>
          <MailContext value={{ client, platform: "web", saveFile: async () => null }}>
            <InvitationCard accountId="box" folder="INBOX" uid={12} invitation={invitation} canSend={canSend} />
          </MailContext>
        </QueryClientProvider>
      </ToastProvider>
    </ThemeProvider>,
  );
  return {
    cached: () => queryClient.getQueryData<Message>(messageKey),
    invalidateSpy,
  };
}

beforeAll(() => {
  vi.stubEnv("TZ", "Europe/Warsaw");
});

afterAll(() => {
  vi.unstubAllEnvs();
});

beforeEach(() => {
  vi.useFakeTimers({ now: new Date("2026-12-27T10:00:00.000Z"), shouldAdvanceTime: true });
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  answerInvitation.mockReset().mockImplementation(async (_a, _f, _u, answer) => ({ answer, savedToSent: true }));
});

describe("InvitationCard", () => {
  it("pokazuje dane zaproszenia, link Dołącz, listę osób i wysyła odpowiedź", async () => {
    const { cached, invalidateSpy } = renderCard();

    expect(screen.getByText("Zaproszenie na spotkanie")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Przegląd projektu" })).toBeInTheDocument();
    expect(screen.getByText("wtorek, 29 grudnia 2026, 10:00–11:00 · co tydzień")).toBeInTheDocument();
    expect(screen.getByText("Sala A")).toBeInTheDocument();
    expect(screen.getByText("(jan@acme.test)")).toBeInTheDocument();
    expect(screen.getByText("Odpowiedź trafi do jan@acme.test.")).toBeInTheDocument();

    const join = screen.getByRole("link", { name: "Dołącz" });
    expect(join).toHaveAttribute("href", "https://meet.google.com/abc-defg-hij");
    expect(join).toHaveAttribute("rel", "noopener noreferrer");

    const toggle = screen.getByRole("button", { name: "Pokaż osoby" });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(toggle);
    expect(screen.getByRole("button", { name: "Ukryj osoby" })).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("Ty")).toBeInTheDocument();
    expect(screen.getByText("Będzie")).toBeInTheDocument();

    const group = screen.getByRole("group", { name: "Odpowiedź na zaproszenie" });
    fireEvent.click(within(group).getByRole("button", { name: "Będę" }));

    expect(await screen.findByText("Wysłano odpowiedź")).toBeInTheDocument();
    expect(screen.getByText("Do: jan@acme.test")).toBeInTheDocument();
    expect(answerInvitation).toHaveBeenCalledWith("box", "INBOX", 12, "accepted");
    expect(cached()?.invitation?.answer).toBe("accepted");
    expect(cached()?.invitation?.attendees[0]?.status).toBe("accepted");
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["messages", "box"] });
    expect(within(group).getByRole("button", { name: "Będę" })).toHaveAttribute("aria-pressed", "true");

    // Kliknięcie już wybranej odpowiedzi nic nie wysyła
    fireEvent.click(within(group).getByRole("button", { name: "Będę" }));
    expect(answerInvitation).toHaveBeenCalledTimes(1);
  });

  it("pozwala zmienić odpowiedź i zachowuje poprzednią po błędzie", async () => {
    const { cached } = renderCard({ ...requestInvitation, answer: "accepted" });
    const group = screen.getByRole("group", { name: "Odpowiedź na zaproszenie" });
    expect(within(group).getByRole("button", { name: "Będę" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.queryByText(/Odpowiedź trafi do/)).not.toBeInTheDocument();

    fireEvent.click(within(group).getByRole("button", { name: "Może" }));
    await waitFor(() =>
      expect(within(group).getByRole("button", { name: "Może" })).toHaveAttribute("aria-pressed", "true"),
    );
    expect(cached()?.invitation?.answer).toBe("tentative");

    answerInvitation.mockRejectedValueOnce(
      new ApiError(502, { code: "MAIL_CONNECTION_FAILED", message: "", details: [] }),
    );
    fireEvent.click(within(group).getByRole("button", { name: "Nie będę" }));
    expect(await screen.findByText(/Nie udało się połączyć z serwerem poczty/)).toBeInTheDocument();
    expect(within(group).getByRole("button", { name: "Może" })).toHaveAttribute("aria-pressed", "true");
    expect(cached()?.invitation?.answer).toBe("tentative");
  });

  it("dla odwołanego spotkania przekreśla tytuł oraz ukrywa Dołącz i przyciski odpowiedzi", () => {
    renderCard({ ...requestInvitation, type: "cancel", canAnswer: false });
    expect(screen.getByText("Spotkanie odwołane")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Przegląd projektu" })).toHaveClass("line-through");
    expect(screen.queryByRole("link", { name: "Dołącz" })).not.toBeInTheDocument();
    expect(screen.queryByRole("group", { name: "Odpowiedź na zaproszenie" })).not.toBeInTheDocument();
  });

  it("nie pokazuje przycisków odpowiedzi bez prawa wysyłania oraz pokazuje uwagę dla przeszłego spotkania", () => {
    const { rerender } = render(
      <ThemeProvider>
        <ToastProvider>
          <QueryClientProvider client={new QueryClient()}>
            <MailContext
              value={{
                client: { mail: { answerInvitation } } as unknown as AvenClient,
                platform: "web",
                saveFile: async () => null,
              }}
            >
              <InvitationCard accountId="box" folder="INBOX" uid={12} invitation={requestInvitation} canSend={false} />
            </MailContext>
          </QueryClientProvider>
        </ToastProvider>
      </ThemeProvider>,
    );
    expect(screen.queryByRole("group", { name: "Odpowiedź na zaproszenie" })).not.toBeInTheDocument();

    rerender(
      <ThemeProvider>
        <ToastProvider>
          <QueryClientProvider client={new QueryClient()}>
            <MailContext
              value={{
                client: { mail: { answerInvitation } } as unknown as AvenClient,
                platform: "web",
                saveFile: async () => null,
              }}
            >
              <InvitationCard
                accountId="box"
                folder="INBOX"
                uid={12}
                invitation={{
                  ...requestInvitation,
                  repeats: null,
                  start: "2026-12-20T09:00:00.000Z",
                  end: "2026-12-20T10:00:00.000Z",
                }}
                canSend
              />
            </MailContext>
          </QueryClientProvider>
        </ToastProvider>
      </ThemeProvider>,
    );
    expect(screen.queryByRole("group", { name: "Odpowiedź na zaproszenie" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Dołącz" })).not.toBeInTheDocument();
    expect(screen.getByText("To spotkanie już się odbyło.")).toBeInTheDocument();
  });
});
