/** „Ustawienia”, „Skrzynki”: nazwa nadawcy i podpis bez podawania hasła. */
import { ApiError, type AvenClient } from "@aven/client";
import { fieldHtml } from "@aven/client/display";
import type { MailAccount, Me } from "@aven/contracts";
import { ThemeProvider, ToastProvider, TooltipProvider } from "@monorise-team/ui";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MailboxSettings } from "../src/components/SettingsView.js";
import { MailContext } from "../src/lib/context.js";
import { editorOf, writeContent } from "./editor.js";
import { EWA } from "./person.js";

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

const COMPANY_SIGNATURE = `<p>${fieldHtml("sender")}</p><p>${fieldHtml("position")}, ${fieldHtml("company")}</p>`;

interface Options {
  account?: MailAccount;
  canSend?: boolean;
  person?: Pick<Me, "employee" | "organization">;
  companySignature?: string | null;
}

async function openSettings({
  account = mailbox,
  canSend = true,
  person = EWA,
  companySignature = null,
}: Options = {}) {
  const client = {
    accounts: { list: vi.fn().mockResolvedValue([account]), update },
    companySignature: { get: async () => ({ content: companySignature }) },
  } as unknown as AvenClient;
  render(
    <ThemeProvider>
      <MailContext value={{ client, platform: "web", saveFile: vi.fn() }}>
        <QueryClientProvider client={new QueryClient()}>
          <TooltipProvider>
            <ToastProvider>
              <MailboxSettings
                person={person}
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

  it("wstawia podpis firmowy z danymi osoby zamiast dotychczasowego", async () => {
    await openSettings({ account: { ...mailbox, signature: "<p>Stary</p>" }, companySignature: COMPANY_SIGNATURE });
    edit();
    fireEvent.click(await screen.findByRole("button", { name: "Wstaw podpis firmowy" }));
    save();
    await waitFor(() => expect(update).toHaveBeenCalled());
    expect(update.mock.lastCall![1].signature).toBe("<p>Ewa Lis</p><p>Księgowa, Acme</p>");
  });

  it("nie zapisuje podpisu z polem, którego AvenMail nie umiał wypełnić", async () => {
    const person = { ...EWA, employee: { ...EWA.employee, jobTitle: null } };
    await openSettings({ person, companySignature: COMPANY_SIGNATURE });
    edit();
    fireEvent.click(await screen.findByRole("button", { name: "Wstaw podpis firmowy" }));
    expect(await screen.findByText("Uzupełnij przed zapisaniem: moje stanowisko")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Zapisz" })).toBeDisabled();
    const field = screen.getByRole("textbox", { name: "Podpis" });
    writeContent(field, editorOf(field).getHTML().replace(fieldHtml("position"), "Kadry"));
    save();
    await waitFor(() => expect(update).toHaveBeenCalled());
    expect(update.mock.lastCall![1].signature).toBe("<p>Ewa Lis</p><p>Kadry, Acme</p>");
  });

  it("bez prawa pisania nie ma czego edytować", async () => {
    await openSettings({ canSend: false });
    expect(screen.queryByRole("button", { name: /Edytuj/ })).toBeNull();
  });
});
