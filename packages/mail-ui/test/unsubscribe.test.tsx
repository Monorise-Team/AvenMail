/** Wypisanie z listy mailingowej: pytanie przed wysłaniem i następny sposób, gdy nadawca odmówi. */
import { ApiError, type AvenClient } from "@aven/client";
import type { Message } from "@aven/contracts";
import { ThemeProvider, ToastProvider } from "@monorise-team/ui";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Unsubscribe } from "../src/components/Unsubscribe.js";
import { MailContext } from "../src/lib/context.js";

const message = {
  uid: 9,
  subject: "Promocje",
  unsubscribe: [
    { type: "request", host: "news.sklep.test" },
    { type: "mail", url: "mailto:wypisz@sklep.test" },
    { type: "page", host: "sklep.test", url: "https://sklep.test/u?id=1" },
  ],
} as Message;

const unsubscribe = vi.fn<AvenClient["mail"]["unsubscribe"]>();
const send = vi.fn<AvenClient["mail"]["send"]>();

function renderButton(canSend = true) {
  const queryClient = new QueryClient();
  const key = ["message", "box", "INBOX", 9];
  queryClient.setQueryData(key, message);
  const client = { mail: { unsubscribe, send } } as unknown as AvenClient;
  render(
    <ThemeProvider>
      <ToastProvider>
        <QueryClientProvider client={queryClient}>
          <MailContext value={{ client, platform: "web", saveFile: async () => null }}>
            <Unsubscribe accountId="box" folder="INBOX" message={message} canSend={canSend} />
          </MailContext>
        </QueryClientProvider>
      </ToastProvider>
    </ThemeProvider>,
  );
  fireEvent.click(screen.getByRole("button", { name: "Wypisz się" }));
  return { dialog: screen.getByRole("dialog"), cached: () => queryClient.getQueryData<Message>(key) };
}

const refused = new ApiError(502, { code: "UNSUBSCRIBE_FAILED", message: "", details: [] });

beforeEach(() => {
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  unsubscribe.mockReset().mockResolvedValue(null);
  send.mockReset().mockResolvedValue({ messageId: "<1@acme.test>", savedToSent: true });
});

describe("wypisanie z listy", () => {
  it("wysyła prośbę dopiero po potwierdzeniu i zabiera przycisk z wiadomości", async () => {
    const { dialog, cached } = renderButton();
    expect(within(dialog).getByText(/news\.sklep\.test/)).toBeInTheDocument();
    expect(unsubscribe).not.toHaveBeenCalled();

    fireEvent.click(within(dialog).getByRole("button", { name: "Wypisz się" }));
    expect(await screen.findByText("Wypisano z listy")).toBeInTheDocument();
    expect(unsubscribe).toHaveBeenCalledWith("box", "INBOX", 9);
    expect(cached()?.unsubscribe).toBeUndefined();
  });

  it("po odmowie nadawcy proponuje list, a bez prawa wysyłania stronę", async () => {
    unsubscribe.mockRejectedValue(refused);
    const { dialog } = renderButton();
    fireEvent.click(within(dialog).getByRole("button", { name: "Wypisz się" }));
    expect(await within(dialog).findByText("Nadawca nie przyjął prośby o wypisanie.")).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: "Wyślij" }));
    await waitFor(() =>
      expect(send).toHaveBeenCalledWith(
        "box",
        expect.objectContaining({ to: [{ name: null, address: "wypisz@sklep.test" }] }),
      ),
    );
  });

  it("stronę otwiera sama osoba, w nowej karcie", async () => {
    unsubscribe.mockRejectedValue(refused);
    const { dialog } = renderButton(false);
    fireEvent.click(within(dialog).getByRole("button", { name: "Wypisz się" }));
    const link = await within(dialog).findByRole("link", { name: "Otwórz stronę" });
    expect(link).toHaveAttribute("href", "https://sklep.test/u?id=1");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
    expect(send).not.toHaveBeenCalled();
  });

  it("brak internetu zostawia ten sam sposób do ponowienia", async () => {
    unsubscribe.mockRejectedValue(new ApiError(0, { code: "INTERNAL_ERROR", message: "", details: [] }));
    const { dialog } = renderButton();
    fireEvent.click(within(dialog).getByRole("button", { name: "Wypisz się" }));
    expect(await within(dialog).findByText(/Brak połączenia/)).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "Wypisz się" })).toBeEnabled();
  });
});
