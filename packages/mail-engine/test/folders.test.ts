/** Zmiany folderów na prawdziwym serwerze poczty (GreenMail); bez AVEN_TEST_IMAP_HOST testy się pomijają. */
import { randomUUID } from "node:crypto";
import type { ImapFlow } from "imapflow";
import { describe, expect, it, vi } from "vitest";
import { renameFolder } from "../src/folders.js";
import {
  changeFolderMessages,
  createFolder,
  deleteFolder,
  listFolders,
  listMessages,
  updateFolder,
  withImap,
  type MailboxConfig,
} from "../src/index.js";

const host = process.env.AVEN_TEST_IMAP_HOST;
const policy = { allowPrivateHosts: true, allowInsecure: true };

function newMailbox(): MailboxConfig {
  const email = `ewa-${randomUUID().slice(0, 8)}@acme.test`;
  return {
    email,
    displayName: "Ewa Nowak",
    password: "dowolne",
    imap: { host: host ?? "127.0.0.1", port: 3143, security: "none" },
    smtp: { host: host ?? "127.0.0.1", port: 3025, security: "none" },
  };
}

const append = (mailbox: MailboxConfig, folder: string, ...subjects: string[]) =>
  withImap(mailbox, policy, async (client) => {
    for (const subject of subjects) {
      await client.append(folder, `Subject: ${subject}\r\nFrom: jan@acme.test\r\n\r\nTreść`);
    }
  });
const paths = async (mailbox: MailboxConfig) => (await listFolders(mailbox, policy)).map(({ path }) => path);
const subjects = async (mailbox: MailboxConfig, folder: string) =>
  (await listMessages(mailbox, policy, { folder, page: 1, pageSize: 20 })).messages
    .map(({ subject }) => subject)
    .sort();

describe.skipIf(!host)("foldery na serwerze GreenMail", { timeout: 60_000 }, () => {
  it("zakłada folder z podfolderem i zmienia nazwę bez utraty wiadomości", async () => {
    const mailbox = newMailbox();
    const clients = await createFolder(mailbox, policy, { name: "Klienci", parent: null });
    const zolw = await createFolder(mailbox, policy, { name: "Żółw i Syn", parent: clients.path });
    expect(await paths(mailbox)).toEqual(["INBOX", clients.path, zolw.path]);
    await append(mailbox, zolw.path, "Umowa");

    await expect(createFolder(mailbox, policy, { name: "Klienci", parent: null })).rejects.toMatchObject({
      code: "CONFLICT",
    });
    await expect(createFolder(mailbox, policy, { name: "inbox", parent: null })).rejects.toMatchObject({
      code: "CONFLICT",
    });
    const delimiter = (await listFolders(mailbox, policy))[0]!.delimiter!;
    await expect(createFolder(mailbox, policy, { name: `A${delimiter}B`, parent: null })).rejects.toMatchObject({
      code: "VALIDATION_FAILED",
    });
    await expect(createFolder(mailbox, policy, { name: "Acme", parent: "Nie ma" })).rejects.toMatchObject({
      code: "NOT_FOUND",
    });

    const partners = await updateFolder(mailbox, policy, { path: clients.path, name: "Partnerzy" });
    const moved = `${partners.path}${delimiter}Żółw i Syn`;
    expect(await paths(mailbox)).toEqual(["INBOX", partners.path, moved]);
    expect(await subjects(mailbox, moved)).toEqual(["Umowa"]);

    await expect(updateFolder(mailbox, policy, { path: partners.path, name: "Partnerzy" })).rejects.toMatchObject({
      code: "CONFLICT",
    });
    await expect(changeFolderMessages(mailbox, policy, { folder: clients.path, action: "read" })).rejects.toMatchObject(
      { code: "NOT_FOUND" },
    );
  });

  it("usuwa folder z podfolderami, a wiadomości przenosi do Kosza", async () => {
    const mailbox = newMailbox();
    const trash = await createFolder(mailbox, policy, { name: "Kosz", parent: null });
    const clients = await createFolder(mailbox, policy, { name: "Klienci", parent: null });
    const acme = await createFolder(mailbox, policy, { name: "Acme", parent: clients.path });
    await createFolder(mailbox, policy, { name: "Klienci 2", parent: null });
    await append(mailbox, clients.path, "Pierwsza");
    await append(mailbox, acme.path, "Druga", "Trzecia");

    await deleteFolder(mailbox, policy, clients.path);
    expect(await paths(mailbox)).toEqual(["INBOX", trash.path, "Klienci 2"]);
    expect(await subjects(mailbox, trash.path)).toEqual(["Druga", "Pierwsza", "Trzecia"]);

    for (const path of ["INBOX", trash.path]) {
      await expect(deleteFolder(mailbox, policy, path)).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
      await expect(updateFolder(mailbox, policy, { path, name: "Inny" })).rejects.toMatchObject({
        code: "VALIDATION_FAILED",
      });
    }
    await expect(deleteFolder(mailbox, policy, clients.path)).rejects.toMatchObject({ code: "NOT_FOUND" });

    // Folder w Koszu znika razem z tym, co w nim zostało
    const old = await createFolder(mailbox, policy, { name: "Stare", parent: trash.path });
    await append(mailbox, old.path, "Czwarta");
    await deleteFolder(mailbox, policy, old.path);
    expect(await subjects(mailbox, trash.path)).toEqual(["Druga", "Pierwsza", "Trzecia"]);
  });

  it("oznacza cały folder jako przeczytany i opróżnia tylko Kosz i Spam", async () => {
    const mailbox = newMailbox();
    const trash = await createFolder(mailbox, policy, { name: "Kosz", parent: null });
    await append(mailbox, "INBOX", "Pierwsza", "Druga");
    await append(mailbox, trash.path, "Trzecia");
    const unread = async () => Object.fromEntries((await listFolders(mailbox, policy)).map((f) => [f.path, f.unread]));

    await changeFolderMessages(mailbox, policy, { folder: "INBOX", action: "read" });
    // Drugi raz nie ma już czego oznaczać
    await changeFolderMessages(mailbox, policy, { folder: "INBOX", action: "read" });
    expect(await unread()).toEqual({ INBOX: 0, Kosz: 1 });

    await expect(changeFolderMessages(mailbox, policy, { folder: "INBOX", action: "empty" })).rejects.toMatchObject({
      code: "VALIDATION_FAILED",
    });
    await changeFolderMessages(mailbox, policy, { folder: trash.path, action: "empty" });
    await changeFolderMessages(mailbox, policy, { folder: trash.path, action: "empty" });
    expect(await subjects(mailbox, trash.path)).toEqual([]);
    expect(await subjects(mailbox, "INBOX")).toEqual(["Druga", "Pierwsza"]);
  });
});

describe("przenoszenie folderu", () => {
  /** Skrzynka z serwera, który trzyma wszystkie foldery w Odebranych, np. `INBOX.Klienci.Acme`. */
  function client(...folders: string[]) {
    const list = ["INBOX", ...folders].map((path) => ({
      path,
      name: path.split(".").at(-1)!,
      parentPath: path.split(".").slice(0, -1).join("."),
      delimiter: ".",
      flags: new Set<string>(),
      subscribed: path !== "INBOX.Klienci.Acme.Stare",
    }));
    const mailboxRename = vi.fn((path: string, newPath: string) => Promise.resolve({ path, newPath }));
    const mailboxSubscribe = vi.fn(() => Promise.resolve(true));
    const mailboxUnsubscribe = vi.fn(() => Promise.resolve(true));
    const fake = {
      namespace: { prefix: "INBOX.", delimiter: "." },
      list: () => Promise.resolve(list),
      mailboxRename,
      mailboxSubscribe,
      mailboxUnsubscribe,
    };
    return { imap: fake as unknown as ImapFlow, mailboxRename, mailboxSubscribe, mailboxUnsubscribe };
  }

  it("zabiera podfoldery i ich subskrypcje do innego folderu", async () => {
    const mailbox = client("INBOX.Klienci", "INBOX.Klienci.Acme", "INBOX.Klienci.Acme.Stare", "INBOX.Partnerzy");
    const request = { path: "INBOX.Klienci.Acme", name: "Acme", parent: "INBOX.Partnerzy" };
    expect(await renameFolder(mailbox.imap, request)).toEqual({ path: "INBOX.Partnerzy.Acme" });
    expect(mailbox.mailboxRename.mock.calls).toEqual([["INBOX.Klienci.Acme", "INBOX.Partnerzy.Acme"]]);
    expect(mailbox.mailboxUnsubscribe.mock.calls).toEqual([["INBOX.Klienci.Acme"], ["INBOX.Klienci.Acme.Stare"]]);
    expect(mailbox.mailboxSubscribe.mock.calls).toEqual([["INBOX.Partnerzy.Acme"]]);
  });

  it("na najwyższy poziom przenosi z przedrostkiem serwera, a bez `parent` zostawia na miejscu", async () => {
    const mailbox = client("INBOX.Klienci", "INBOX.Klienci.Acme");
    await renameFolder(mailbox.imap, { path: "INBOX.Klienci.Acme", name: "Acme", parent: null });
    await renameFolder(mailbox.imap, { path: "INBOX.Klienci.Acme", name: "Beta" });
    expect(mailbox.mailboxRename.mock.calls.map(([, target]) => target)).toEqual(["INBOX.Acme", "INBOX.Klienci.Beta"]);
  });

  it("nie przenosi do siebie, do swojego podfolderu ani na zajęte miejsce", async () => {
    const mailbox = client("INBOX.Klienci", "INBOX.Klienci.Acme", "INBOX.Acme");
    for (const parent of ["INBOX.Klienci", "INBOX.Klienci.Acme"]) {
      await expect(
        renameFolder(mailbox.imap, { path: "INBOX.Klienci", name: "Klienci", parent }),
      ).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
    }
    await expect(
      renameFolder(mailbox.imap, { path: "INBOX.Klienci.Acme", name: "Acme", parent: null }),
    ).rejects.toMatchObject({ code: "CONFLICT" });
    expect(mailbox.mailboxRename).not.toHaveBeenCalled();
  });
});
