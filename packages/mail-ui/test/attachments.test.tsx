/** Pliki w czytanej i pisanej wiadomości: pobieranie, dodawanie, przekazywanie dalej. */
import type { AvenClient } from "@aven/client";
import type { Me, Message } from "@aven/contracts";
import { ThemeProvider } from "@monorise-team/ui";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MailApp } from "../src/index.js";

const me: Me = {
  account: { id: "acc", email: "jan@acme.test" },
  employee: { id: "emp", firstName: "Jan", lastName: "Kowalski", fullName: "Jan Kowalski", jobTitle: null },
  organization: { id: "org", name: "Acme" },
  capabilities: { hasProductAccess: true, readMail: true, sendMail: true, manageMailboxes: true },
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
    { id: "2", filename: "umowa.pdf", contentType: "application/pdf", size: 2048, inline: false },
    { id: "3", filename: "logo.png", contentType: "image/png", size: 10, inline: true },
  ],
};

const attachment = vi.fn();
const send = vi.fn();
const saveFile = vi.fn();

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
  for (const mock of [attachment, send, saveFile]) mock.mockReset();
  attachment.mockResolvedValue(new ArrayBuffer(3));
  saveFile.mockResolvedValue("umowa (1).pdf");
  send.mockResolvedValue({ messageId: null, sentCopy: true });
});

describe("załączniki", () => {
  it("pobiera plik i mówi, pod jaką nazwą go zapisano", async () => {
    renderApp();
    fireEvent.click(await screen.findByText("Umowa"));
    const list = await screen.findByRole("list", { name: "Załączniki" });
    expect(within(list).getAllByRole("button")).toHaveLength(1);
    fireEvent.click(within(list).getByRole("button", { name: "Pobierz umowa.pdf, 2 KB" }));
    expect(await screen.findByText("Zapisano w folderze Pobrane: umowa (1).pdf")).toBeInTheDocument();
    expect(attachment).toHaveBeenCalledWith("box", "INBOX", 7, "2");
    expect(saveFile).toHaveBeenCalledWith("umowa.pdf", expect.any(ArrayBuffer));

    attachment.mockRejectedValue(new Error("x"));
    fireEvent.click(within(list).getByRole("button"));
    expect(await screen.findByText(/Coś poszło nie tak/)).toBeInTheDocument();
  });

  it("przekazuje dalej z plikiem ze skrzynki i nowym plikiem, a usuniętego nie wysyła", async () => {
    renderApp();
    fireEvent.click(await screen.findByText("Umowa"));
    fireEvent.click(await screen.findByRole("button", { name: "Przekaż dalej" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText("Do"), { target: { value: "ewa@acme.test" } });

    const added = new File(["nowy"], "nowy.txt");
    fireEvent.drop(window, { dataTransfer: filesData(added, new File(["zly"], "zbedny.txt")) });
    fireEvent.click(await within(dialog).findByRole("button", { name: "Usuń załącznik zbedny.txt" }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Wyślij" }));
    await waitFor(() => expect(send).toHaveBeenCalled());
    const [id, input, files] = send.mock.calls[0]!;
    expect(id).toBe("box");
    expect(input).toMatchObject({ subject: "Fwd: Umowa", attachments: [{ folder: "INBOX", uid: 7, id: "2" }] });
    expect(files).toEqual([added]);
  });

  it("ze schowka bierze zdjęcie, ale przy tekście zostaje przy tekście", async () => {
    renderApp();
    fireEvent.click(await screen.findByRole("button", { name: /Napisz|Nowa wiadomość/ }));
    const dialog = await screen.findByRole("dialog");
    const text = within(dialog).getByLabelText("Treść");
    const image = new File(["png"], "image.png", { type: "image/png" });
    fireEvent.paste(text, { clipboardData: { ...filesData(image), types: ["text/plain", "Files"] } });
    expect(within(dialog).queryByRole("list", { name: "Załączniki" })).toBeNull();
    fireEvent.paste(text, { clipboardData: filesData(image) });
    expect(within(dialog).getByText("image.png")).toBeInTheDocument();

    const heavy = new File([], "film.mov");
    Object.defineProperty(heavy, "size", { value: 26 * 1024 * 1024 });
    fireEvent.drop(window, { dataTransfer: filesData(heavy) });
    expect(await within(dialog).findByText(/a mogą mieć najwyżej 25 MB/)).toBeInTheDocument();
  });
});
