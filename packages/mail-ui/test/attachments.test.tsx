/** Pliki w czytanej i pisanej wiadomości: pobieranie, dodawanie, przekazywanie dalej. */
import type { AvenClient } from "@aven/client";
import type { Me, Message } from "@aven/contracts";
import { ThemeProvider } from "@monorise-team/ui";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MailApp } from "../src/index.js";
import { changePreferences } from "../src/lib/preferences.js";
import { clipboard, editorOf } from "./editor.js";

const me: Me = {
  account: { id: "acc", email: "jan@acme.test" },
  employee: { id: "emp", firstName: "Jan", lastName: "Kowalski", fullName: "Jan Kowalski", jobTitle: null },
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
const message: Message = {
  uid: 7,
  subject: "Umowa",
  from: { name: "Anna Nowak", address: "anna@acme.test" },
  to: [{ name: null, address: "jan@acme.test" }],
  cc: [],
  bcc: [],
  replyTo: [],
  date: "2026-12-20T10:00:00.000Z",
  preview: "",
  seen: true,
  flagged: false,
  answered: false,
  draft: false,
  hasAttachments: true,
  size: 1024,
  messageId: null,
  inReplyTo: null,
  references: [],
  html: null,
  text: "W załączniku",
  attachments: [
    { id: "4", filename: "budowa.jpg", contentType: "application/octet-stream", size: 4096, inline: false },
    { id: "5", filename: "strona.html", contentType: "text/html", size: 512, inline: false },
    { id: "2", filename: "umowa.pdf", contentType: "application/pdf", size: 2048, inline: false },
    { id: "3", filename: "logo.png", contentType: "image/png", size: 10, inline: true },
  ],
};

const attachment = vi.fn();
const send = vi.fn();
const saveFile = vi.fn();
const createObjectURL = vi.fn();

function renderApp() {
  const client = {
    session: { me: async () => me },
    accounts: { list: async () => [{ id: "box", email: "jan@acme.test", displayName: null }] },
    mail: {
      folders: async () => [{ path: "INBOX", name: "INBOX", role: "inbox", unread: 0, total: 1 }],
      messages: async () => ({ folder: "INBOX", messages: [message], total: 1, page: 1, pageSize: 50 }),
      message: async () => message,
      attachment,
      send,
    },
  } as unknown as AvenClient;
  render(
    <ThemeProvider>
      <MailApp client={client} platform="desktop" saveFile={saveFile} />
    </ThemeProvider>,
  );
}

const filesData = (...files: File[]) => ({
  types: ["Files"],
  items: files.map((file) => ({ kind: "file", getAsFile: () => file })),
});

beforeEach(() => {
  window.location.hash = "";
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  URL.createObjectURL = createObjectURL;
  URL.revokeObjectURL = vi.fn();
  for (const mock of [attachment, send, saveFile, createObjectURL]) mock.mockReset();
  createObjectURL.mockImplementation((blob: Blob) => `blob:${blob.type}`);
  attachment.mockResolvedValue(new ArrayBuffer(3));
  saveFile.mockResolvedValue("umowa (1).pdf");
  send.mockResolvedValue({ messageId: null, sentCopy: true });
});

describe("załączniki", () => {
  it("pobiera plik i mówi, pod jaką nazwą go zapisano", async () => {
    renderApp();
    fireEvent.click(await screen.findByText("Umowa"));
    const list = await screen.findByRole("list", { name: "Załączniki" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(3);
    fireEvent.click(within(list).getByRole("button", { name: "Pobierz umowa.pdf" }));
    expect(await screen.findByText("Zapisano w folderze Pobrane: umowa (1).pdf")).toBeInTheDocument();
    expect(attachment).toHaveBeenCalledWith("box", "INBOX", 7, "2");
    expect(saveFile).toHaveBeenCalledWith("umowa.pdf", expect.any(ArrayBuffer));

    attachment.mockRejectedValue(new Error("x"));
    fireEvent.click(within(list).getByRole("button", { name: "Pobierz strona.html, 512 B" }));
    expect(await screen.findByText(/Coś poszło nie tak/)).toBeInTheDocument();
  });

  it("pokazuje miniaturę i podgląd, a pliku HTML nigdy nie otwiera", async () => {
    renderApp();
    fireEvent.click(await screen.findByText("Umowa"));
    const list = await screen.findByRole("list", { name: "Załączniki" });
    // Miniaturę ma tylko zdjęcie; typ pochodzi z naszej listy, a nie od nadawcy
    await waitFor(() => expect(list.querySelectorAll("img")).toHaveLength(1));
    expect(list.querySelector("img")).toHaveAttribute("src", "blob:image/jpeg");
    expect(attachment.mock.calls).toEqual([["box", "INBOX", 7, "4"]]);

    fireEvent.click(within(list).getByRole("button", { name: "Pokaż budowa.jpg, 4 KB" }));
    const dialog = await screen.findByRole("dialog", { name: "budowa.jpg" });
    expect(await within(dialog).findByRole("img", { name: "budowa.jpg" })).toBeInTheDocument();
    expect(within(dialog).getByText("1 z 2 · JPG · 4 KB")).toBeInTheDocument();
    // Podgląd bierze zdjęcie pobrane na miniaturę
    expect(attachment).toHaveBeenCalledTimes(1);

    // Skrót „R” działa dopiero po zamknięciu podglądu, a strzałka przechodzi do następnego pliku z podglądem
    fireEvent.keyDown(dialog, { key: "r" });
    fireEvent.keyDown(dialog, { key: "ArrowRight" });
    expect(await within(dialog).findByTitle("umowa.pdf")).toHaveAttribute("src", "blob:application/pdf#navpanes=0");
    expect(screen.getAllByRole("dialog")).toHaveLength(1);
    expect(createObjectURL.mock.calls.map(([blob]) => (blob as Blob).type)).not.toContain("text/html");

    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(screen.getByRole("list", { name: "Załączniki" })).toBeInTheDocument();
  });

  it("pobiera wszystkie pliki jednym przyciskiem", async () => {
    renderApp();
    fireEvent.click(await screen.findByText("Umowa"));
    fireEvent.click(await screen.findByRole("button", { name: "Pobierz wszystkie" }));
    expect(await screen.findByText("Zapisano w folderze Pobrane: 3 załączniki")).toBeInTheDocument();
    expect(saveFile.mock.calls.map(([name]) => name as string)).toEqual(["budowa.jpg", "strona.html", "umowa.pdf"]);
  });

  it("przekazuje dalej z plikiem ze skrzynki i nowym plikiem, a usuniętego nie wysyła", async () => {
    changePreferences({ undoSeconds: 0 });
    renderApp();
    fireEvent.click(await screen.findByText("Umowa"));
    const toolbar = await screen.findByRole("toolbar", { name: "Działania na wiadomości" });
    fireEvent.click(within(toolbar).getByRole("button", { name: "Przekaż dalej" }));
    const dialog = await screen.findByRole("region", { name: "Fwd: Umowa" });
    fireEvent.change(within(dialog).getByLabelText("Do"), { target: { value: "ewa@acme.test" } });

    const added = new File(["nowy"], "nowy.txt");
    fireEvent.drop(window, { dataTransfer: filesData(added, new File(["zly"], "zbedny.txt")) });
    fireEvent.click(await within(dialog).findByRole("button", { name: "Usuń załącznik zbedny.txt" }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Wyślij" }));
    await waitFor(() => expect(send).toHaveBeenCalled());
    const [id, input, files] = send.mock.calls[0]!;
    expect(id).toBe("box");
    expect(input).toMatchObject({
      subject: "Fwd: Umowa",
      attachments: ["4", "5", "2"].map((id) => ({ folder: "INBOX", uid: 7, id })),
    });
    expect(files).toEqual([added]);
  });

  it("zdjęcie ze schowka trafia do treści, inne pliki do załączników, a przy tekście zostaje sam tekst", async () => {
    vi.stubGlobal("createImageBitmap", async () => ({ width: 1200, height: 800, close: vi.fn() }));
    renderApp();
    fireEvent.click(await screen.findByRole("button", { name: /Napisz|Nowa wiadomość/ }));
    const dialog = await screen.findByRole("dialog");
    const text = within(dialog).getByLabelText("Treść");
    const image = new File(["png"], "image.png", { type: "image/png" });
    fireEvent.paste(text, { clipboardData: clipboard([image], { "text/plain": "Komórka z Excela" }) });
    expect(text).toHaveTextContent("Komórka z Excela");
    fireEvent.paste(text, { clipboardData: clipboard([image]) });
    await waitFor(() => expect(within(text).getByRole("img", { name: "Obraz" })).toHaveAttribute("width", "600"));
    expect(editorOf(text).getHTML()).toContain(`src="data:image/png;base64,${btoa("png")}"`);
    expect(within(dialog).queryByRole("list", { name: "Załączniki" })).toBeNull();
    fireEvent.paste(text, { clipboardData: clipboard([new File(["pdf"], "umowa.pdf", { type: "application/pdf" })]) });
    expect(within(dialog).getByText("umowa.pdf")).toBeInTheDocument();

    const heavy = new File([], "film.mov");
    Object.defineProperty(heavy, "size", { value: 26 * 1024 * 1024 });
    fireEvent.drop(window, { dataTransfer: filesData(heavy) });
    expect(await within(dialog).findByText(/a mogą mieć najwyżej 25 MB/)).toBeInTheDocument();
  });
});
