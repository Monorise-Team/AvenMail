/** „Ustawienia”, „Skrzynki”: nazwa nadawcy i podpis bez podawania hasła. */
import { ApiError, type AvenClient } from "@aven/client";
import type { MailAccount } from "@aven/contracts";
import { ThemeProvider, ToastProvider, TooltipProvider } from "@monorise-team/ui";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MailboxSettings } from "../src/components/SettingsView.js";
import { MailContext } from "../src/lib/context.js";
import { writeContent } from "./editor.js";

const mailbox: MailAccount = {
  id: "box",
  email: "anna@acme.test",
  displayName: "Ana Nowak",
  signature: null,
  username: null,
  imap: { host: "imap.acme.test", port: 993, security: "ssl" },
  smtp: { host: "smtp.acme.test", port: 465, security: "ssl" },
  createdAt: "2026-12-01T08:00:00.000Z",
};

const update = vi.fn<AvenClient["accounts"]["update"]>();

async function openSettings({ account = mailbox, canSend = true } = {}) {
  const client = {
    accounts: { list: vi.fn().mockResolvedValue([account]), update },
  } as unknown as AvenClient;
  render(
    <ThemeProvider>
      <MailContext value={{ client, platform: "web", saveFile: vi.fn() }}>
        <QueryClientProvider client={new QueryClient()}>
          <TooltipProvider>
            <ToastProvider>
              <MailboxSettings
                userName="Anna Nowak"
                canManage={false}
                canSend={canSend}
                onAdd={vi.fn()}
                onRemoved={vi.fn()}
              />
            </ToastProvider>
          </TooltipProvider>
        </QueryClientProvider>
      </MailContext>
    </ThemeProvider>,
  );
  return screen.findByRole("list", { name: "Skrzynki" });
}

const edit = () => fireEvent.click(screen.getByRole("button", { name: "Edytuj nazwę i podpis anna@acme.test" }));
const save = () => fireEvent.click(screen.getByRole("button", { name: "Zapisz" }));

beforeEach(() => {
  update.mockReset();
  update.mockImplementation(async (_, { displayName, signature }) => ({
    ...mailbox,
    displayName: displayName || null,
    signature: signature || null,
  }));
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
});

describe("nazwa nadawcy i podpis", () => {
  it("zapisuje obie wartości i od razu pokazuje je na karcie skrzynki", async () => {
    const list = await openSettings();
    expect(within(list).getByText("Brak")).toBeInTheDocument();
    edit();
    fireEvent.change(screen.getByLabelText("Nazwa nadawcy"), { target: { value: "Anna Nowak" } });
    writeContent(screen.getByRole("textbox", { name: "Podpis" }), "<p><strong>Anna</strong></p><p>Acme</p>");
    save();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(update).toHaveBeenCalledWith("box", {
      displayName: "Anna Nowak",
      signature: "<p><strong>Anna</strong></p><p>Acme</p>",
    });
    expect(within(list).getByText("Anna Nowak")).toBeInTheDocument();
    expect(within(list).getByText(/Anna\s+Acme/)).toBeInTheDocument();
  });

  it("wyczyszczony podpis zapisuje jako pusty, a błąd zostawia okno otwarte", async () => {
    await openSettings({ account: { ...mailbox, signature: "<p>Anna</p>" } });
    edit();
    update.mockRejectedValueOnce(
      new ApiError(503, { code: "INTERNAL_ERROR", message: "Spróbuj ponownie za chwilę", details: [] }),
    );
    writeContent(screen.getByRole("textbox", { name: "Podpis" }), "<p> </p>");
    save();
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(update).toHaveBeenLastCalledWith("box", { displayName: "Ana Nowak", signature: "" });
    save();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("bez prawa pisania nie ma czego edytować", async () => {
    await openSettings({ canSend: false });
    expect(screen.queryByRole("button", { name: /Edytuj/ })).toBeNull();
  });
});
