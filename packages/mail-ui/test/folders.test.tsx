/** Zakładanie, zmiana, usuwanie i zwijanie folderów z paska bocznego. */
import { ApiError, type AvenClient } from "@aven/client";
import type { Folder, MailAccount, Me } from "@aven/contracts";
import { ThemeProvider } from "@monorise-team/ui";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MailApp } from "../src/index.js";

const anna: Me = {
  account: { id: "acc-1", email: "anna@acme.test" },
  employee: { id: "emp-1", firstName: "Anna", lastName: "Nowak", fullName: "Anna Nowak", jobTitle: null },
  organization: { id: "org-1", name: "Acme" },
  capabilities: {
    hasProductAccess: true,
    readMail: true,
    sendMail: true,
    manageMailboxes: true,
    manageTemplates: true,
  },
  apps: { products: ["avenmail"], portal: false },
  support: null,
};

const account: MailAccount = {
  id: "box-1",
  email: "anna@acme.test",
  displayName: null,
  signature: null,
  username: null,
  imap: { host: "imap.acme.test", port: 993, security: "ssl" },
  smtp: { host: "smtp.acme.test", port: 465, security: "ssl" },
  createdAt: "2026-12-01T08:00:00.000Z",
};

const folder = (path: string, change: Partial<Folder> = {}): Folder => ({
  path,
  name: path.split("/").at(-1)!,
  role: null,
  unread: 0,
  total: 0,
  delimiter: "/",
  ...change,
});

/** Foldery na serwerze; zmiany naprawdę je zmieniają. */
let onServer: Folder[];
const messages = vi.fn();
const createFolder = vi.fn<AvenClient["mail"]["createFolder"]>();
const updateFolder = vi.fn<AvenClient["mail"]["updateFolder"]>();
const deleteFolder = vi.fn<AvenClient["mail"]["deleteFolder"]>();
const changeFolderMessages = vi.fn<AvenClient["mail"]["changeFolderMessages"]>();

beforeEach(() => {
  window.location.hash = "";
  window.localStorage.clear();
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  onServer = [
    folder("INBOX", { role: "inbox", total: 5, unread: 2 }),
    folder("Trash", { role: "trash", total: 3 }),
    folder("Klienci"),
    folder("Klienci/Acme", { total: 14, unread: 4 }),
    folder("Projekty"),
  ];
  messages
    .mockReset()
    .mockImplementation((_: string, path: string) =>
      Promise.resolve({ folder: path, messages: [], total: 0, page: 1, pageSize: 50 }),
    );
  createFolder.mockReset().mockImplementation((_, { name, parent }) => {
    const path = parent ? `${parent}/${name}` : name;
    onServer = [...onServer, folder(path)];
    return Promise.resolve({ path });
  });
  updateFolder.mockReset().mockImplementation((_, { path, name, parent }) => {
    const above = parent === undefined ? path.split("/").slice(0, -1).join("/") : parent;
    const to = above ? `${above}/${name}` : name;
    onServer = onServer.map((item) =>
      item.path === path || item.path.startsWith(`${path}/`)
        ? folder(to + item.path.slice(path.length), { total: item.total, unread: item.unread })
        : item,
    );
    return Promise.resolve({ path: to });
  });
  deleteFolder.mockReset().mockImplementation((_, path) => {
    onServer = onServer.filter((item) => item.path !== path && !item.path.startsWith(`${path}/`));
    return Promise.resolve(null);
  });
  changeFolderMessages.mockReset().mockResolvedValue(null);
});

async function openMail() {
  const client = {
    session: { me: () => Promise.resolve(anna) },
    accounts: { list: () => Promise.resolve([account]) },
    mail: {
      folders: () => Promise.resolve(onServer),
      messages,
      createFolder,
      updateFolder,
      deleteFolder,
      changeFolderMessages,
    },
  } as unknown as AvenClient;
  render(
    <ThemeProvider>
      <MailApp client={client} platform="web" />
    </ThemeProvider>,
  );
  await screen.findByRole("button", { name: "Klienci" });
}

const sidebar = () => within(screen.getByRole("navigation", { name: "Foldery" }));
const row = (name: string) => sidebar().getByRole("button", { name });

async function choose(name: string, action: string) {
  fireEvent.contextMenu(row(name));
  fireEvent.click(await screen.findByRole("menuitem", { name: action }));
}

async function writeName(dialog: HTMLElement, name: string, confirm: string) {
  fireEvent.change(within(dialog).getByRole("textbox", { name: "Nazwa folderu" }), { target: { value: name } });
  fireEvent.click(within(dialog).getByRole("button", { name: confirm }));
}

describe("foldery w pasku bocznym", () => {
  it("zakłada folder, a zajętej nazwy nie przyjmuje", async () => {
    await openMail();
    fireEvent.click(sidebar().getByRole("button", { name: "Nowy folder" }));
    const dialog = await screen.findByRole("dialog", { name: "Nowy folder" });
    await writeName(dialog, "projekty", "Utwórz");
    expect(await within(dialog).findByText("Masz już tutaj folder o tej nazwie")).toBeInTheDocument();
    expect(createFolder).not.toHaveBeenCalled();
    await writeName(dialog, " Umowy ", "Utwórz");
    await waitFor(() => expect(createFolder).toHaveBeenCalledExactlyOnceWith("box-1", { name: "Umowy", parent: null }));
    expect(await screen.findByRole("button", { name: "Umowy" })).toBeInTheDocument();
  });

  it("zakłada podfolder i pokazuje powód, gdy serwer go nie przyjął", async () => {
    createFolder.mockRejectedValue(
      new ApiError(409, { code: "CONFLICT", message: "Folder already exists", details: [] }),
    );
    await openMail();
    await choose("Klienci", "Nowy podfolder");
    await writeName(await screen.findByRole("dialog", { name: "Nowy folder w „Klienci”" }), "Beta", "Utwórz");
    expect(await screen.findByText("Nie udało się utworzyć folderu")).toBeInTheDocument();
    expect(screen.getByText("Masz już tutaj folder o tej nazwie.")).toBeInTheDocument();
    expect(createFolder).toHaveBeenCalledExactlyOnceWith("box-1", { name: "Beta", parent: "Klienci" });
  });

  it("po zmianie nazwy nadrzędnego zostaje otwarty ten sam podfolder", async () => {
    await openMail();
    fireEvent.click(row("Acme, nieprzeczytane: 4"));
    await choose("Klienci", "Zmień nazwę");
    await writeName(await screen.findByRole("dialog", { name: "Zmień nazwę folderu" }), "Firmy", "Zapisz");
    await screen.findByRole("button", { name: "Firmy" });
    expect(updateFolder).toHaveBeenCalledExactlyOnceWith("box-1", {
      path: "Klienci",
      name: "Firmy",
      parent: undefined,
    });
    await waitFor(() => expect(row("Acme, nieprzeczytane: 4")).toHaveAttribute("aria-current", "page"));
    expect(messages).toHaveBeenLastCalledWith("box-1", "Firmy/Acme", 1, 50);
  });

  it("usuwa folder po potwierdzeniu i wraca do Odebranych", async () => {
    await openMail();
    fireEvent.click(row("Acme, nieprzeczytane: 4"));
    await choose("Klienci", "Usuń folder");
    const dialog = await screen.findByRole("dialog", { name: "Usunąć folder „Klienci”?" });
    expect(dialog).toHaveTextContent("jego podfoldery (1). Wiadomości (14) trafią do Kosza.");
    expect(deleteFolder).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole("button", { name: "Usuń folder" }));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Klienci" })).not.toBeInTheDocument());
    expect(deleteFolder).toHaveBeenCalledExactlyOnceWith("box-1", "Klienci");
    expect(row("Odebrane, nieprzeczytane: 2")).toHaveAttribute("aria-current", "page");
  });

  it("opróżnia Kosz, ale nie daje go usunąć ani zmienić", async () => {
    await openMail();
    fireEvent.contextMenu(row("Kosz"));
    const items = await screen.findAllByRole("menuitem");
    expect(items.map(({ textContent }) => textContent)).toEqual(["Opróżnij Kosz"]);
    fireEvent.click(items[0]!);
    const dialog = await screen.findByRole("dialog", { name: "Opróżnić Kosz?" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Opróżnij Kosz" }));
    await waitFor(() =>
      expect(changeFolderMessages).toHaveBeenCalledExactlyOnceWith("box-1", { folder: "Trash", action: "empty" }),
    );
  });

  it("zwinięty folder chowa podfoldery, liczy ich nieprzeczytane i nie zapisuje ich nazw", async () => {
    await openMail();
    fireEvent.click(sidebar().getByRole("button", { name: "Zwiń folder Klienci" }));
    expect(sidebar().queryByRole("button", { name: /^Acme/ })).not.toBeInTheDocument();
    expect(row("Klienci, nieprzeczytane: 4")).toBeInTheDocument();
    expect(JSON.stringify({ ...window.localStorage })).not.toMatch(/Klienci|Acme/);
    fireEvent.keyDown(row("Klienci, nieprzeczytane: 4"), { key: "ArrowRight" });
    expect(row("Acme, nieprzeczytane: 4")).toBeInTheDocument();
  });
});
