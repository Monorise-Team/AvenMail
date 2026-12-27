/** Szablony i podpis firmowy: wstawianie w wiadomość, pola do wypełnienia, „Ustawienia” i podpowiedź dla nowej skrzynki. */
import type { AvenClient } from "@aven/client";
import { emptyDraft, fieldHtml, type Draft } from "@aven/client/display";
import type { Contact, MailAccount, MailTemplate, Me } from "@aven/contracts";
import { ThemeProvider, ToastProvider, TooltipProvider } from "@monorise-team/ui";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Composer } from "../src/components/Composer.js";
import { TemplateSettings } from "../src/components/TemplateSettings.js";
import { MailApp } from "../src/index.js";
import { MailContext } from "../src/lib/context.js";
import { cleanTemplate } from "../src/lib/html.js";
import type { OutgoingMessage } from "../src/lib/outbox.js";
import { changePreferences } from "../src/lib/preferences.js";
import { richDraft, richNew } from "../src/lib/rich-drafts.js";
import { editorOf, writeContent } from "./editor.js";
import { EWA } from "./person.js";

const template = (values: Partial<MailTemplate>): MailTemplate => ({
  id: "invoice",
  scope: "personal",
  name: "Przypomnienie o fakturze",
  subject: "Faktura",
  content: `<p>Dzień dobry, ${fieldHtml("recipient")}</p><p>${fieldHtml("sender")}, ${fieldHtml("company")}</p>`,
  updatedAt: "2026-12-27T08:00:00.000Z",
  ...values,
});
const COMPANY = template({ id: "offer", scope: "company", name: "Oferta", subject: "", content: "<p>Oferta</p>" });
const ANNA: Contact = { name: "Anna Nowak", address: "anna@beta.test" };

let templates: MailTemplate[];
let signature: string | null;
const create = vi.fn<AvenClient["templates"]["create"]>();
const update = vi.fn<AvenClient["templates"]["update"]>();
const remove = vi.fn<AvenClient["templates"]["remove"]>();
const setSignature = vi.fn<AvenClient["companySignature"]["set"]>();
const onSend = vi.fn<(message: OutgoingMessage, archive?: boolean) => void>();

const library = {
  templates: { list: async () => templates, create, update, remove },
  companySignature: { get: async () => ({ content: signature }), set: setSignature },
};

function show(content: ReactNode) {
  const client = {
    ...library,
    mail: { saveDraft: vi.fn(), deleteDraft: vi.fn(), contacts: async () => [ANNA] },
  } as unknown as AvenClient;
  render(
    <ThemeProvider>
      <MailContext value={{ client, platform: "web", saveFile: vi.fn() }}>
        <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
          <TooltipProvider>
            <ToastProvider>{content}</ToastProvider>
          </TooltipProvider>
        </QueryClientProvider>
      </MailContext>
    </ThemeProvider>,
  );
}

beforeEach(() => {
  window.location.hash = "";
  window.localStorage.clear();
  changePreferences({ undoSeconds: 0 });
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  for (const mock of [create, update, remove, setSignature, onSend]) mock.mockReset();
  templates = [template({}), COMPANY];
  signature = null;
});

describe("szablon w oknie pisania", () => {
  const box = { id: "box", email: "ewa@acme.test", displayName: null, signature: "<p>Ewa</p>" };

  function write(draft: Partial<Draft> = {}) {
    show(
      <Composer person={EWA} account={box} draft={richNew(box, draft)} canArchive onSend={onSend} onClose={vi.fn()} />,
    );
    return screen.getByLabelText("Treść");
  }
  async function choose(name: string) {
    const button = screen.getByRole("button", { name: "Szablon" });
    await waitFor(() => expect(button).toBeEnabled());
    fireEvent.pointerDown(button, { button: 0, ctrlKey: false, pointerType: "mouse" });
    fireEvent.click(await screen.findByRole("menuitem", { name }));
  }
  const send = (name = "Wyślij") => fireEvent.click(screen.getByRole("button", { name }));
  const sent = async () => (await onSend.mock.calls.at(-1)![0].prepared).draft;

  it("staje nad podpisem, dostaje moje dane, a odbiorcę bierze z pola „Do” dopiero przy wysyłaniu", async () => {
    const text = write({ to: "Anna Nowak <anna@beta.test>" });
    await choose("Przypomnienie o fakturze");
    expect(screen.getByLabelText("Temat")).toHaveValue("Faktura");
    expect(text).toHaveTextContent("Dzień dobry, Anna Nowak");
    // W treści nadal jest pole, bo odbiorca może się zmienić
    expect(editorOf(text).getHTML()).toBe(
      `<p>Dzień dobry, ${fieldHtml("recipient")}</p><p>Ewa Lis, Acme</p><p></p><p>Ewa</p>`,
    );
    send();
    const { html, subject } = await sent();
    expect(subject).toBe("Faktura");
    expect(html).toContain("Dzień dobry, Anna Nowak</p>");
    expect(html).not.toContain("data-field");
  });

  it("nie zmienia wpisanego tematu, a imię zna też z podpowiedzi adresów", async () => {
    const text = write({ to: "anna@beta.test", subject: "Mój temat" });
    await choose("Przypomnienie o fakturze");
    expect(screen.getByLabelText("Temat")).toHaveValue("Mój temat");
    await waitFor(() => expect(text).toHaveTextContent("Dzień dobry, Anna Nowak"));
  });

  it("pyta o puste pole i dopiero z odpowiedzią wysyła, tak samo jak wybrano za pierwszym razem", async () => {
    write({ to: "jan@beta.test" });
    await choose("Przypomnienie o fakturze");
    send("Wyślij i archiwizuj");
    const dialog = await screen.findByRole("dialog", { name: "Uzupełnij pola" });
    expect(onSend).not.toHaveBeenCalled();
    const confirm = within(dialog).getByRole("button", { name: "Wstaw i wyślij" });
    expect(confirm).toBeDisabled();
    fireEvent.change(within(dialog).getByLabelText("Imię i nazwisko odbiorcy"), { target: { value: "Jan <Kos>" } });
    fireEvent.click(confirm);
    expect(onSend).toHaveBeenCalledTimes(1);
    expect(onSend.mock.lastCall![1]).toBe(true);
    expect((await sent()).html).toContain("Dzień dobry, Jan &lt;Kos&gt;</p>");
  });

  it("przy kilku odbiorcach nie zgaduje imienia, a powrót do wiadomości niczego nie zmienia", async () => {
    const text = write({ to: "Anna Nowak <anna@beta.test>, Jan Kos <jan@beta.test>" });
    await choose("Przypomnienie o fakturze");
    const before = editorOf(text).getHTML();
    send();
    const dialog = await screen.findByRole("dialog", { name: "Uzupełnij pola" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Wróć do wiadomości" }));
    expect(onSend).not.toHaveBeenCalled();
    expect(editorOf(text).getHTML()).toBe(before);
  });

  it("pole przeżywa zapis wersji roboczej, a sama jego wartość nie zaczyna wiadomości", async () => {
    const onUpdate = vi.fn();
    const saved = `<div><p>Do: ${fieldHtml("recipient")} <span data-field="obcy">inne</span></p></div>`;
    show(
      <Composer
        person={EWA}
        account={box}
        draft={richDraft({ ...emptyDraft, to: "anna@beta.test", html: saved })}
        onSend={onSend}
        onClose={vi.fn()}
      />,
    );
    const text = screen.getByLabelText("Treść");
    editorOf(text).on("update", onUpdate);
    expect(text).toHaveTextContent("Do: [imię i nazwisko odbiorcy] inne");
    await waitFor(() => expect(text).toHaveTextContent("Do: Anna Nowak inne"));
    expect(onUpdate).not.toHaveBeenCalled();
    expect(editorOf(text).can().undo()).toBe(false);
  });
});

describe("„Ustawienia”, „Szablony”", () => {
  const dialog = () => within(screen.getByRole("dialog"));
  const click = async (name: string) => fireEvent.click(await screen.findByRole("button", { name }));

  it("dodaje szablon dopiero z nazwą i treścią", async () => {
    show(<TemplateSettings canManage />);
    await click("Nowy szablon firmowy");
    fireEvent.click(dialog().getByRole("button", { name: "Zapisz" }));
    expect(dialog().getByRole("alert")).toHaveTextContent("Wpisz nazwę szablonu");
    fireEvent.change(dialog().getByLabelText("Nazwa"), { target: { value: " Powitanie " } });
    fireEvent.click(dialog().getByRole("button", { name: "Zapisz" }));
    expect(dialog().getByRole("alert")).toHaveTextContent("Wpisz treść szablonu");
    const content = `<p>Witaj, ${fieldHtml("recipient")}</p>`;
    writeContent(dialog().getByRole("textbox", { name: "Treść" }), content);
    create.mockResolvedValue(template({ id: "new", scope: "company", name: "Powitanie", subject: "", content }));
    fireEvent.click(dialog().getByRole("button", { name: "Zapisz" }));
    const list = await screen.findByRole("list", { name: "Szablony firmowe" });
    expect(within(list).getByText("Powitanie")).toBeInTheDocument();
    expect(create).toHaveBeenCalledWith({ scope: "company", name: "Powitanie", subject: "", content });
  });

  it("zmienia i usuwa szablon", async () => {
    show(<TemplateSettings canManage={false} />);
    await click("Zmień szablon Przypomnienie o fakturze");
    fireEvent.change(dialog().getByLabelText("Nazwa"), { target: { value: "Ponaglenie" } });
    update.mockResolvedValue(template({ name: "Ponaglenie" }));
    fireEvent.click(dialog().getByRole("button", { name: "Zapisz" }));
    await click("Usuń szablon Ponaglenie");
    expect(update.mock.lastCall![0]).toBe("invoice");
    remove.mockResolvedValue(null);
    fireEvent.click(dialog().getByRole("button", { name: "Usuń" }));
    expect(await screen.findByText("Nie masz jeszcze szablonów.")).toBeInTheDocument();
    expect(remove).toHaveBeenCalledWith("invoice");
  });

  it("bez prawa do szablonów firmy tylko je pokazuje", async () => {
    signature = `<p>${fieldHtml("sender")}</p>`;
    show(<TemplateSettings canManage={false} />);
    expect(await screen.findByText("Zmienia je osoba, która ma do tego prawo w całej firmie.")).toBeInTheDocument();
    expect(screen.getByText("[moje imię i nazwisko]")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /firmowy|szablon Oferta/ })).toBeNull();
  });

  it("zapisuje i usuwa podpis firmowy", async () => {
    show(<TemplateSettings canManage />);
    await click("Dodaj podpis");
    writeContent(dialog().getByRole("textbox", { name: "Podpis" }), "<p>Acme</p>");
    setSignature.mockImplementation(async ({ content }) => ({ content: content || null }));
    fireEvent.click(dialog().getByRole("button", { name: "Zapisz" }));
    await click("Usuń podpis firmowy");
    expect(setSignature).toHaveBeenLastCalledWith({ content: "<p>Acme</p>" });
    fireEvent.click(dialog().getByRole("button", { name: "Usuń" }));
    expect(await screen.findByText("Firma nie ma jeszcze wspólnego podpisu.")).toBeInTheDocument();
    expect(setSignature).toHaveBeenLastCalledWith({ content: "" });
  });

  it("czyści szablon innej osoby przed pokazaniem", () => {
    expect(cleanTemplate(`<p style="color:red" onclick="x()">A<img src=x>${fieldHtml("company")}</p>`)).toBe(
      `<p>A${fieldHtml("company")}</p>`,
    );
  });
});

describe("nowa skrzynka w firmie", () => {
  const account = { id: "new", email: "ewa@acme.test", displayName: null, signature: null } as MailAccount;

  async function addMailbox(sendMail = true) {
    const me: Me = {
      ...EWA,
      account: { id: "acc", email: "ewa@acme.test" },
      capabilities: { hasProductAccess: true, readMail: true, sendMail, manageMailboxes: true, manageTemplates: false },
      apps: { products: [], portal: false },
      support: null,
    };
    let accounts: MailAccount[] = [];
    const add = vi.fn(async () => {
      accounts = [account];
      return account;
    });
    const client = {
      ...library,
      session: { me: async () => me },
      accounts: { list: async () => accounts, create: add },
      mail: {
        folders: async () => [],
        messages: async (_: string, folder: string) => ({ folder, messages: [], total: 0, page: 1, pageSize: 50 }),
        contacts: async () => [],
      },
    } as unknown as AvenClient;
    render(
      <ThemeProvider>
        <MailApp client={client} platform="web" />
      </ThemeProvider>,
    );
    fireEvent.click((await screen.findAllByRole("button", { name: "Dodaj skrzynkę" }))[0]!);
    const dialog = within(await screen.findByRole("dialog", { name: "Dodaj skrzynkę" }));
    fireEvent.change(dialog.getByLabelText("Adres e-mail"), { target: { value: account.email } });
    fireEvent.change(dialog.getByLabelText("Hasło"), { target: { value: "x" } });
    fireEvent.click(dialog.getByRole("button", { name: "Połącz" }));
    await waitFor(() => expect(add).toHaveBeenCalled());
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Dodaj skrzynkę" })).toBeNull());
  }

  it("proponuje podpis firmowy z danymi osoby", async () => {
    signature = `<p>${fieldHtml("sender")}</p>`;
    await addMailbox();
    const dialog = within(await screen.findByRole("dialog", { name: "Nazwa nadawcy i podpis" }));
    expect(dialog.getByText("Firma ma wspólny podpis. Zapisz go albo zmień po swojemu.")).toBeInTheDocument();
    expect(dialog.getByRole("textbox", { name: "Podpis" })).toHaveTextContent("Ewa Lis");
  });

  it("nie pyta o nic, gdy firma nie ma podpisu", async () => {
    await addMailbox();
    await act(async () => {});
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
