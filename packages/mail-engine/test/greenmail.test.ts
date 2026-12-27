/**
 * Silnik na prawdziwym serwerze poczty (GreenMail: `pnpm mail:test-server` albo usługa w CI).
 * Bez zmiennej AVEN_TEST_IMAP_HOST testy się pomijają.
 */
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import type { BatchAction, MessageSummary } from "@aven/contracts";
import { describe, expect, it } from "vitest";
import {
  answerInvitation,
  appendToSent,
  changeMessages,
  deleteDraft,
  getAttachments,
  getMessage,
  listContacts,
  getMessageDetails,
  getMessageSource,
  getThread,
  listFiles,
  listFolders,
  listMessages,
  listNewsletters,
  MailError,
  saveDraft,
  searchMessages,
  sendMessage,
  unsubscribe,
  verifyMailbox,
  withImap,
  type MailboxConfig,
} from "../src/index.js";

const host = process.env.AVEN_TEST_IMAP_HOST;
const policy = { allowPrivateHosts: true, allowInsecure: true };
const user = `anna-${randomUUID().slice(0, 8)}@acme.test`;
const config: MailboxConfig = {
  email: user,
  displayName: "Anna Kowalska",
  password: "dowolne",
  imap: { host: host ?? "127.0.0.1", port: 3143, security: "none" },
  smtp: { host: host ?? "127.0.0.1", port: 3025, security: "none" },
};

async function waitFor<T>(check: () => Promise<T | undefined>, tries = 20): Promise<T> {
  for (let i = 0; i < tries; i++) {
    const value = await check();
    if (value !== undefined) return value;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error("Nie doczekano się wyniku");
}

describe.skipIf(!host)("silnik na serwerze GreenMail", () => {
  it("loguje się, wysyła, czyta, oznacza, przenosi i usuwa", { timeout: 60_000 }, async () => {
    await verifyMailbox(config, policy);

    const subject = `Faktura za listopad ${randomUUID().slice(0, 6)}`;
    const sent = await sendMessage(config, policy, {
      to: [{ name: "Anna", address: user }],
      cc: [],
      bcc: [],
      subject,
      text: "Cześć, w załączniku faktura. Termin płatności 14 dni.",
    });
    expect(sent.messageId).toMatch(/@/);

    const summary = await waitFor(async () => {
      const page = await listMessages(config, policy, { folder: "INBOX", page: 1, pageSize: 20 });
      return page.messages.find((message) => message.subject === subject);
    });
    expect(summary.seen).toBe(false);
    expect(summary.from?.address).toBe(user);
    expect(summary.preview).toContain("faktura");

    const message = await getMessage(config, policy, { folder: "INBOX", uid: summary.uid });
    expect(message.text).toContain("Termin płatności 14 dni");
    expect(message.to[0]?.address).toBe(user);

    await changeMessages(config, policy, {
      folder: "INBOX",
      uids: [summary.uid],
      action: { type: "flags", seen: true, flagged: true },
    });
    const after = await listMessages(config, policy, { folder: "INBOX", page: 1, pageSize: 20 });
    expect(after.messages.find((m) => m.uid === summary.uid)).toMatchObject({ seen: true, flagged: true });

    await withImap(config, policy, (client) => client.mailboxCreate("Klienci").then(() => undefined));
    await changeMessages(config, policy, {
      folder: "INBOX",
      uids: [summary.uid],
      action: { type: "move", to: "Klienci" },
    });
    const folders = await listFolders(config, policy);
    expect(folders.find((folder) => folder.path === "Klienci")?.total).toBe(1);
    expect(folders[0]?.role).toBe("inbox");
    // Po tym numerze aplikacja poznaje, że przyszła nowa wiadomość
    expect(folders[0]?.uidNext).toBeGreaterThan(1);

    const moved = await listMessages(config, policy, { folder: "Klienci", page: 1, pageSize: 20 });
    const result = await changeMessages(config, policy, {
      folder: "Klienci",
      uids: [moved.messages[0]!.uid],
      action: { type: "delete" },
    });
    expect(result).toEqual({ moved: null, permanently: true });

    expect(await appendToSent(config, policy, sent.raw)).toBe(false);
  });

  it("zmienia wiele wiadomości naraz i mówi, gdzie teraz są", { timeout: 60_000 }, async () => {
    const mailbox = { ...config, email: `jan-${randomUUID().slice(0, 8)}@acme.test` };
    await withImap(mailbox, policy, async (client) => {
      for (const [index, subject] of ["Pierwsza", "Druga", "Trzecia", "Czwarta"].entries()) {
        const date = new Date(Date.UTC(2026, 11, 1 + index));
        const headers = [`Subject: ${subject}`, "From: ewa@acme.test", `Date: ${date.toUTCString()}`];
        await client.append("INBOX", [...headers, "", "Treść"].join("\r\n"), [], date);
      }
    });
    const list = async (folder: string) =>
      (await listMessages(mailbox, policy, { folder, page: 1, pageSize: 20 })).messages;
    const subjects = async (folder: string) => (await list(folder)).map(({ subject }) => subject);
    const change = (folder: string, uids: number[], action: BatchAction) =>
      changeMessages(mailbox, policy, { folder, uids, action });
    const uidsOf = (messages: MessageSummary[], ...names: string[]) =>
      messages.filter(({ subject }) => names.includes(subject)).map(({ uid }) => uid);

    const inbox = await list("INBOX");
    await change("INBOX", uidsOf(inbox, "Pierwsza", "Druga"), { type: "flags", seen: true });
    expect((await list("INBOX")).map(({ seen }) => seen)).toEqual([false, false, true, true]);

    // Skrzynka bez archiwum dostaje je przy pierwszym użyciu, a nowe numery pozwalają cofnąć przeniesienie
    const archived = await change("INBOX", uidsOf(inbox, "Pierwsza", "Druga", "Trzecia"), { type: "archive" });
    expect(archived).toMatchObject({ moved: { folder: "Archive" }, permanently: false });
    expect(await subjects("Archive")).toEqual(["Trzecia", "Druga", "Pierwsza"]);
    expect(await subjects("INBOX")).toEqual(["Czwarta"]);
    expect(archived.moved!.uids).toHaveLength(3);
    await change("Archive", archived.moved!.uids, { type: "move", to: "INBOX" });
    expect(await subjects("INBOX")).toEqual(["Czwarta", "Trzecia", "Druga", "Pierwsza"]);

    await withImap(mailbox, policy, (client) => client.mailboxCreate("Trash").then(() => undefined));
    const trashed = await change("INBOX", uidsOf(await list("INBOX"), "Trzecia", "Czwarta"), { type: "delete" });
    expect(trashed).toMatchObject({ moved: { folder: "Trash" }, permanently: false });
    expect(await change("Trash", uidsOf(await list("Trash"), "Trzecia"), { type: "delete" })).toEqual({
      moved: null,
      permanently: true,
    });
    expect(await subjects("Trash")).toEqual(["Czwarta"]);
    expect(await subjects("INBOX")).toEqual(["Druga", "Pierwsza"]);
  });

  it("zamiast uszkodzonej daty od nadawcy pokazuje datę przyjęcia", async () => {
    const mailbox = { ...config, email: `ewa-${randomUUID().slice(0, 8)}@acme.test` };
    const received = new Date(Date.UTC(2026, 11, 3));
    await withImap(mailbox, policy, async (client) => {
      await client.append("INBOX", "Subject: Zła data\r\nDate: w piątek\r\n\r\nTreść", [], received);
    });
    const { messages } = await listMessages(mailbox, policy, { folder: "INBOX", page: 1, pageSize: 20 });
    expect(messages.map(({ date }) => date)).toEqual([received.toISOString()]);
  });

  it("wysyła pliki i oddaje je bez zmian", { timeout: 60_000 }, async () => {
    const subject = `Umowa ${randomUUID().slice(0, 6)}`;
    const pdf = Buffer.from([0x25, 0x50, 0x44, 0x46, 0x00, 0xff, 0x0d, 0x0a, 0x2e, 0x0d, 0x0a]);
    const notes = Buffer.from("Zażółć gęślą jaźń\n.\nkoniec");
    await sendMessage(
      config,
      policy,
      { to: [{ name: null, address: user }], cc: [], bcc: [], subject, text: "Umowa" },
      [
        { filename: "Umowa – żółta (1).pdf", contentType: "application/pdf", content: pdf },
        { filename: "notatki.txt", contentType: "text/plain", content: notes },
      ],
    );
    const { uid, hasAttachments } = await waitFor(async () => {
      const page = await listMessages(config, policy, { folder: "INBOX", page: 1, pageSize: 20 });
      return page.messages.find((message) => message.subject === subject);
    });
    expect(hasAttachments).toBe(true);
    const { attachments } = await getMessage(config, policy, { folder: "INBOX", uid });
    expect(attachments).toEqual([
      { id: "2", filename: "Umowa – żółta (1).pdf", contentType: "application/pdf", size: pdf.length, inline: false },
      { id: "3", filename: "notatki.txt", contentType: "text/plain", size: notes.length, inline: false },
    ]);

    const files = await getAttachments(config, policy, { folder: "INBOX", uid, ids: ["3", "2"] });
    expect(files.map(({ filename }) => filename)).toEqual(["notatki.txt", "Umowa – żółta (1).pdf"]);
    expect(files[0]!.content.equals(notes)).toBe(true);
    expect(files[1]!.content.equals(pdf)).toBe(true);
    await expect(getAttachments(config, policy, { folder: "INBOX", uid, ids: ["2", "9"] })).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
  });

  it("ukrywa na liście tylko obrazy widoczne w treści, a numery plików są takie jak w IMAP", async () => {
    const part = (headers: string[], body: string) => [...headers, "", body].join("\r\n");
    const base64 = (type: string, extra: string[], text: string) =>
      part([`Content-Type: ${type}`, "Content-Transfer-Encoding: base64", ...extra], btoa(text));
    const multipart = (type: string, boundary: string, parts: string[], headers: string[] = []) =>
      part(
        [...headers, `Content-Type: multipart/${type}; boundary=${boundary}`],
        [...parts.map((item) => `--${boundary}\r\n${item}`), `--${boundary}--`, ""].join("\r\n"),
      );
    const forwarded = multipart(
      "mixed",
      "C",
      [part(["Content-Type: text/plain"], "Stara"), base64("application/zip", [], "stary-plik")],
      ["Subject: Stara", "From: jan@acme.test"],
    );
    const raw = multipart(
      "mixed",
      "A",
      [
        multipart("related", "B", [
          part(["Content-Type: text/html"], '<p>Logo <img src="cid:logo"></p>'),
          base64("image/png", ["Content-ID: <logo>", "Content-Disposition: inline; filename=logo.png"], "obraz"),
          base64("image/png", ["Content-ID: <inny>", "Content-Disposition: inline; filename=inny.png"], "inny"),
        ]),
        base64("application/pdf", ["Content-Disposition: inline; filename=faktura.pdf"], "faktura"),
        part(["Content-Type: message/rfc822"], forwarded),
      ],
      ["Subject: Apple Mail", "From: anna@acme.test", "MIME-Version: 1.0"],
    );
    const uid = await withImap(config, policy, async (client) => {
      const result = await client.append("INBOX", raw);
      return result ? result.uid! : 0;
    });

    const message = await getMessage(config, policy, { folder: "INBOX", uid });
    expect(message.html).toContain(`src="data:image/png;base64,${btoa("obraz")}"`);
    const files = message.attachments.map(({ id, filename, inline }) => ({ id, filename, inline }));
    expect(files).toEqual([
      { id: "1.2", filename: "logo.png", inline: true },
      { id: "1.3", filename: "inny.png", inline: false },
      { id: "2", filename: "faktura.pdf", inline: false },
      { id: "3", filename: "wiadomość.eml", inline: false },
    ]);
    const contents = await getAttachments(config, policy, { folder: "INBOX", uid, ids: files.map(({ id }) => id) });
    expect(contents.map(({ content }) => content.toString())).toEqual([
      "obraz",
      "inny",
      "faktura",
      expect.stringContaining("Subject: Stara"),
    ]);
    await withImap(config, policy, async (client) => {
      const lock = await client.getMailboxLock("INBOX");
      try {
        const { content } = await client.download(String(uid), "2", { uid: true });
        const chunks: Buffer[] = [];
        for await (const chunk of content!) chunks.push(chunk as Buffer);
        expect(Buffer.concat(chunks).toString()).toBe("faktura");
      } finally {
        lock.release();
      }
    });
  });

  it("spisuje pliki z głównych folderów razem, od najnowszych, bez pobierania ich", { timeout: 60_000 }, async () => {
    const mailbox = { ...config, email: `pliki-${randomUUID().slice(0, 8)}@acme.test` };
    const day = (number: number) => new Date(Date.UTC(2026, 11, number, 12));
    const withFiles = (subject: string, date: Date, ...parts: string[]) => {
      // Wiadomość w wiadomości musi mieć inną granicę części niż ta, w której jest
      const boundary = `X${date.getTime()}`;
      return [
        `Subject: ${subject}`,
        "From: Ewa Nowak <ewa@acme.test>",
        "To: anna@acme.test",
        `Date: ${date.toUTCString()}`,
        "MIME-Version: 1.0",
        `Content-Type: multipart/mixed; boundary=${boundary}`,
        "",
        ...["Content-Type: text/plain\r\n\r\nTreść", ...parts].map((part) => `--${boundary}\r\n${part}`),
        `--${boundary}--`,
        "",
      ].join("\r\n");
    };
    const base64 = (type: string, disposition: string, size: number) =>
      [
        `Content-Type: ${type}`,
        "Content-Transfer-Encoding: base64",
        `Content-Disposition: ${disposition}`,
        "",
        Buffer.alloc(size, "a").toString("base64").replace(/.{76}/g, "$&\r\n"),
      ].join("\r\n");
    const pdf = base64("application/pdf", "attachment; filename*=UTF-8''Umowa%20%C5%BC%C3%B3%C5%82ta.pdf", 5_700);
    const photo = base64("image/jpeg", "inline; filename=budowa.jpg", 300);
    await withImap(mailbox, policy, async (client) => {
      for (const folder of ["Sent", "Archive", "Klienci", "Trash"]) await client.mailboxCreate(folder);
      await client.append("INBOX", withFiles("Umowa", day(10), pdf, photo), [], day(10));
      // Później dodana, ale starsza: kolejność jest według daty, a nie numeru
      await client.append("INBOX", withFiles("Stara", day(1), pdf), [], day(1));
      await client.append("INBOX", "Subject: Bez pliku\r\nFrom: ewa@acme.test\r\n\r\nTreść", [], day(11));
      await client.append("INBOX", withFiles("Sam tekst", day(9)), [], day(9));
      await client.append("Sent", withFiles("Moja", day(12), pdf), [], day(12));
      await client.append(
        "Archive",
        withFiles("Przekazana", day(5), `Content-Type: message/rfc822\r\n\r\n${withFiles("Oryginalna", day(4), pdf)}`),
        [],
        day(5),
      );
      await client.append("Klienci", withFiles("Od klienta", day(13), pdf), [], day(13));
      await client.append("Trash", withFiles("Usunięta", day(14), pdf), [], day(14));
    });
    const files = (query: { folder?: string; since?: string; page?: number; pageSize?: number } = {}) =>
      listFiles(mailbox, policy, { page: 1, pageSize: 100, ...query });
    const subjects = async (query?: Parameters<typeof files>[0]) =>
      (await files(query)).messages.map(({ folder, subject }) => `${folder}: ${subject}`);

    expect(await subjects()).toEqual(["Sent: Moja", "INBOX: Umowa", "Archive: Przekazana", "INBOX: Stara"]);
    expect(await subjects({ folder: "Klienci" })).toEqual(["Klienci: Od klienta"]);
    expect(await subjects({ since: "2026-12-05" })).toEqual(["Sent: Moja", "INBOX: Umowa", "Archive: Przekazana"]);
    expect(await subjects({ pageSize: 2 })).toEqual(["Sent: Moja", "INBOX: Umowa"]);
    expect(await subjects({ pageSize: 2, page: 2 })).toEqual(["Archive: Przekazana"]);
    await expect(files({ folder: "Nie ma takiego" })).rejects.toBeInstanceOf(MailError);

    const { total, messages } = await files();
    expect(total).toBe(5);
    expect(messages[1]).toMatchObject({
      from: { name: "Ewa Nowak", address: "ewa@acme.test" },
      to: [{ name: null, address: "anna@acme.test" }],
      date: day(10).toISOString(),
      files: [
        { id: "2", filename: "Umowa żółta.pdf", contentType: "application/pdf" },
        { id: "3", filename: "budowa.jpg", contentType: "image/jpeg" },
      ],
    });
    expect(Math.abs(messages[1]!.files[0]!.size - 5_700)).toBeLessThan(20);
    expect(messages[2]!.files).toMatchObject([{ id: "2", filename: "wiadomość.eml", contentType: "message/rfc822" }]);

    const { folder, uid, files: listed } = messages[1]!;
    const [content] = await getAttachments(mailbox, policy, { folder, uid, ids: [listed[0]!.id] });
    expect(content).toMatchObject({ filename: "Umowa żółta.pdf", contentType: "application/pdf" });
    expect(content!.content).toHaveLength(5_700);
  });

  it("zbiera nadawców newsletterów z samych nagłówków", { timeout: 60_000 }, async () => {
    const mailbox = { ...config, email: `newslettery-${randomUUID().slice(0, 8)}@acme.test` };
    const day = (value: number) => new Date(Date.UTC(2026, 11, value, 9));
    const LEAVE = "List-Unsubscribe: <https://sklep.test/u>, <mailto:wypisz@sklep.test>";
    const raw = (from: string, subject: string, date: Date, ...headers: string[]) =>
      Buffer.from(
        [`From: ${from}`, "To: anna@acme.test", `Subject: ${subject}`, `Date: ${date.toUTCString()}`, ...headers]
          .concat("", "Treść")
          .join("\r\n"),
      );
    await withImap(mailbox, policy, async (client) => {
      const add = (folder: string, message: Buffer, date: Date, flags: string[] = []) =>
        client.append(folder, message, flags, date);
      await client.mailboxCreate("Spam").catch(() => undefined);
      await add("INBOX", raw("Sklep <News@sklep.test>", "Stara oferta", day(1), LEAVE), day(1), ["\\Seen"]);
      await add(
        "INBOX",
        raw("Portal <info@portal.test>", "Artykuly", day(4), "List-Unsubscribe: <https://portal.test/u>"),
        day(4),
      );
      await add("INBOX", raw("Sklep Acme <news@sklep.test>", "Nowa oferta", day(8), LEAVE), day(8));
      await add("INBOX", raw("Sklep Acme <news@sklep.test>", "Twoje zamówienie", day(9)), day(9));
      await add("INBOX", raw("Ewa <ewa@acme.test>", "Spotkanie", day(10)), day(10));
      await add("Spam", raw("Loteria <x@loteria.test>", "Wygrana", day(10), LEAVE), day(10));
    });

    const { newsletters } = await listNewsletters(mailbox, policy, { folder: "INBOX" });
    expect(newsletters).toMatchObject([
      {
        from: { name: "Sklep Acme", address: "news@sklep.test" },
        subject: "Nowa oferta",
        date: day(8).toISOString(),
        unread: 1,
        unsubscribe: [{ type: "mail" }, { type: "page", host: "sklep.test" }],
      },
      { from: { address: "info@portal.test" }, subject: "Artykuly", unread: 1 },
    ]);
    const { messages } = await listMessages(mailbox, policy, { folder: "INBOX", page: 1, pageSize: 20 });
    const subjects = newsletters[0]!.uids.map((uid) => messages.find((message) => message.uid === uid)?.subject);
    expect(subjects).toEqual(["Nowa oferta", "Stara oferta"]);

    const recent = await listNewsletters(mailbox, policy, { folder: "INBOX", since: "2026-12-03" });
    expect(recent.newsletters.map(({ uids }) => uids.length)).toEqual([1, 1]);
    expect(await listNewsletters(mailbox, policy, { folder: "Spam" })).toEqual({ newsletters: [] });
    await expect(listNewsletters(mailbox, policy, { folder: "Nie ma takiego" })).rejects.toBeInstanceOf(MailError);
  });

  it(
    "szuka w folderze po treści, nadawcy, polskich znakach i stronicuje od najnowszych",
    { timeout: 60_000 },
    async () => {
      const folder = `Szukanie-${randomUUID().slice(0, 6)}`;
      const makeRaw = (from: string, subject: string, body: string) =>
        [
          `From: ${from}`,
          `To: ${user}`,
          `Subject: ${subject}`,
          `Date: ${new Date().toUTCString()}`,
          "MIME-Version: 1.0",
          "Content-Type: text/plain; charset=utf-8",
          "Content-Transfer-Encoding: 8bit",
          "",
          body,
        ].join("\r\n");

      const uids = await withImap(config, policy, async (client) => {
        await client.mailboxCreate(folder);
        const created: number[] = [];
        for (const [from, subject, body] of [
          ["jan@acme.test", "Propozycja", "Cześć, w środku jest słowo kompas."],
          ["anna@acme.test", "Wycieczka", "Nad jeziorem pływała żółta łódź."],
          ["marek@acme.test", "Raport pierwszy", "Wspólne hasło: latarnia oraz kartka."],
          ["marek@acme.test", "Raport drugi", "Wspólne hasło: latarnia i statek."],
          ["ewa@acme.test", "Raport trzeci", "Wspólne hasło: latarnia na brzegu."],
        ] as const) {
          const result = await client.append(folder, makeRaw(from, subject, body));
          created.push(result ? result.uid! : 0);
        }
        return created;
      });

      const byBody = await searchMessages(config, policy, { folder, query: "kompas", page: 1, pageSize: 10 });
      expect(byBody.total).toBe(1);
      expect(byBody.messages[0]?.uid).toBe(uids[0]);

      const bySender = await searchMessages(config, policy, { folder, query: "jan@acme.test", page: 1, pageSize: 10 });
      expect(bySender.total).toBe(1);
      expect(bySender.messages[0]?.uid).toBe(uids[0]);

      const polish = await searchMessages(config, policy, { folder, query: "żółta łódź", page: 1, pageSize: 10 });
      expect(polish.total).toBe(1);
      expect(polish.messages[0]?.uid).toBe(uids[1]);

      const narrowed = await searchMessages(config, policy, {
        folder,
        query: "latarnia kartka",
        page: 1,
        pageSize: 10,
      });
      expect(narrowed.total).toBe(1);
      expect(narrowed.messages[0]?.uid).toBe(uids[2]);

      const reversed = await searchMessages(config, policy, {
        folder,
        query: "kartka latarnia",
        page: 1,
        pageSize: 10,
      });
      expect(reversed.total).toBe(1);
      expect(reversed.messages[0]?.uid).toBe(uids[2]);

      const empty = await searchMessages(config, policy, {
        folder,
        query: "nieistniejacehaslo",
        page: 1,
        pageSize: 10,
      });
      expect(empty).toEqual({ folder, messages: [], total: 0, page: 1, pageSize: 10 });

      const page1 = await searchMessages(config, policy, { folder, query: "latarnia", page: 1, pageSize: 2 });
      expect(page1.total).toBe(3);
      expect(page1.messages.map((message) => message.uid)).toEqual([uids[4], uids[3]]);

      const page2 = await searchMessages(config, policy, { folder, query: "latarnia", page: 2, pageSize: 2 });
      expect(page2.total).toBe(3);
      expect(page2.messages.map((message) => message.uid)).toEqual([uids[2]]);
    },
  );

  it("szuka z warunkami oraz zwraca szczegóły nagłówków i źródło wiadomości", { timeout: 60_000 }, async () => {
    const folder = `Warunki-${randomUUID().slice(0, 6)}`;
    const makeRaw = ({
      from,
      to,
      cc,
      subject,
      body,
      withAttachment = false,
    }: {
      from: string;
      to: string;
      cc?: string;
      subject: string;
      body: string;
      withAttachment?: boolean;
    }) => {
      const headers = [
        `From: ${from}`,
        `To: ${to}`,
        ...(cc ? [`Cc: ${cc}`] : []),
        // GreenMail psuje polskie litery wpisane w nagłówku bez kodowania
        `Subject: =?UTF-8?B?${Buffer.from(subject).toString("base64")}?=`,
        `Date: ${new Date("2026-12-15T10:00:00.000Z").toUTCString()}`,
        "Message-ID: <warunek@bilans.test>",
        "Authentication-Results: mx.acme.test; spf=pass smtp.mailfrom=bilans.test; dkim=pass header.d=bilans.test; dmarc=pass header.from=bilans.test",
        "User-Agent: TestMailer/1.0",
        "MIME-Version: 1.0",
      ];
      if (withAttachment) {
        return [
          ...headers,
          "Content-Type: multipart/mixed; boundary=BOUND",
          "",
          "--BOUND",
          "Content-Type: text/plain; charset=utf-8",
          "",
          body,
          "--BOUND",
          'Content-Type: text/plain; name="faktura.txt"',
          'Content-Disposition: attachment; filename="faktura.txt"',
          "",
          "zalacznik",
          "--BOUND--",
          "",
        ].join("\r\n");
      }
      return [...headers, "Content-Type: text/plain; charset=utf-8", "", body].join("\r\n");
    };

    const uids = await withImap(config, policy, async (client) => {
      await client.mailboxCreate(folder);
      const first = await client.append(
        folder,
        makeRaw({
          from: "Biuro Bilans <biuro@bilans.test>",
          to: user,
          cc: "ksiegowosc@acme.test",
          subject: "Faktura grudzień",
          body: "W załączniku faktura za grudzień.",
          withAttachment: true,
        }),
        ["\\Flagged"],
      );
      const second = await client.append(
        folder,
        makeRaw({
          from: "Jan Nowak <jan@partner.test>",
          to: user,
          subject: "Spotkanie",
          body: "Potwierdzam termin spotkania.",
        }),
        ["\\Seen"],
      );
      return [first ? first.uid! : 0, second ? second.uid! : 0] as const;
    });

    // GreenMail porównuje cały adres; zwykłe serwery szukają też jego fragmentu
    const byCond = await searchMessages(config, policy, {
      folder,
      query:
        'od:biuro@bilans.test do:ksiegowosc@acme.test temat:"Faktura grudzień" ma:załącznik jest:gwiazdka jest:nieprzeczytane',
      page: 1,
      pageSize: 10,
    });
    expect(byCond.messages.map((m) => m.uid)).toEqual([uids[0]]);

    const seenOnly = await searchMessages(config, policy, {
      folder,
      query: "is:read from:jan@partner.test",
      page: 1,
      pageSize: 10,
    });
    expect(seenOnly.messages.map((m) => m.uid)).toEqual([uids[1]]);

    const details = await getMessageDetails(config, policy, { folder, uid: uids[0] });
    expect(details.from).toEqual({ name: "Biuro Bilans", address: "biuro@bilans.test" });
    expect(details.cc).toEqual([{ name: null, address: "ksiegowosc@acme.test" }]);
    expect(details.authentication).toEqual({
      spf: { result: "pass", domain: "bilans.test" },
      dkim: { result: "pass", domain: "bilans.test" },
      dmarc: { result: "pass", domain: "bilans.test" },
      server: "mx.acme.test",
      trusted: false,
    });
    expect(details.mailer).toBe("TestMailer/1.0");
    // Ten sam wynik ma otwarta wiadomość: od niego zależą obrazy od zaufanych nadawców
    const opened = await getMessage(config, policy, { folder, uid: uids[0] });
    expect(opened.authentication).toEqual(details.authentication);

    const source = await getMessageSource(config, policy, { folder, uid: uids[0] });
    expect(source.toString("utf8")).toContain("W załączniku faktura za grudzień.");
  });

  it("wypisuje z listy adresem z wiadomości, ale nie ze spamu", async () => {
    const requests: string[] = [];
    const server = createServer((request, response) => {
      requests.push(`${request.method} ${request.url}`);
      response.writeHead(200).end();
    });
    await new Promise<void>((resolve) => server.listen(0, resolve));
    const url = `http://localhost:${(server.address() as AddressInfo).port}/wypisz?id=7`;
    const newsletter = [
      "From: Sklep <news@sklep.test>",
      "Subject: Promocje",
      `List-Unsubscribe: <${url}>`,
      "List-Unsubscribe-Post: List-Unsubscribe=One-Click",
      "",
      "Nowe promocje",
    ].join("\r\n");
    const [inbox, junk, plain] = await withImap(config, policy, async (client) => {
      await client.mailboxCreate("Spam");
      const added = [
        await client.append("INBOX", newsletter),
        await client.append("Spam", newsletter),
        await client.append("INBOX", "From: jan@acme.test\r\nSubject: Obiad\r\n\r\nO 13?"),
      ];
      return added.map((result) => (result ? result.uid! : 0));
    });

    try {
      const message = await getMessage(config, policy, { folder: "INBOX", uid: inbox! });
      expect(message.unsubscribe).toEqual([
        { type: "request", host: "localhost" },
        { type: "page", host: "localhost", url },
      ]);
      await unsubscribe(config, policy, { folder: "INBOX", uid: inbox! });
      expect(requests).toEqual(["POST /wypisz?id=7"]);

      for (const target of [
        { folder: "Spam", uid: junk! },
        { folder: "INBOX", uid: plain! },
      ]) {
        const plainMessage = await getMessage(config, policy, target);
        expect(plainMessage).not.toHaveProperty("unsubscribe");
        expect(plainMessage).not.toHaveProperty("authentication");
        await expect(unsubscribe(config, policy, target)).rejects.toMatchObject({ code: "UNSUBSCRIBE_FAILED" });
      }
      expect(requests).toHaveLength(1);
    } finally {
      server.close();
    }
  });

  it("wersja robocza z obrazem w treści wraca taka sama, a na liście plików są tylko pliki", async () => {
    const image = `data:image/png;base64,${Buffer.from("obraz").toString("base64")}`;
    const saved = await saveDraft(
      config,
      policy,
      {
        to: [],
        cc: [],
        bcc: [],
        subject: "Zażółć plan",
        text: "Zażółć [Plan]",
        html: `<div><p>Zażółć <b>gęślą</b></p><img alt="Plan" src="${image}"></div>`,
      },
      [{ filename: "umowa.pdf", contentType: "application/pdf", content: Buffer.from("pdf") }],
    );
    expect(saved.attachments.map(({ filename }) => filename)).toEqual(["umowa.pdf"]);
    const opened = await getMessage(config, policy, { folder: saved.folder, uid: saved.uid });
    expect(opened.html).toContain("Zażółć <b>gęślą</b>");
    expect(opened.hasAttachments).toBe(true);
    expect(opened.html).toContain(`src="${image}"`);
    const file = await getAttachments(config, policy, {
      folder: saved.folder,
      uid: saved.uid,
      ids: [saved.attachments[0]!.id],
    });
    expect(file[0]!.content.toString()).toBe("pdf");

    // Sam obraz w treści to nie załącznik, więc lista nie pokazuje spinacza
    const withoutFile = await saveDraft(
      config,
      policy,
      {
        to: [],
        cc: [],
        bcc: [],
        subject: "Sam obraz",
        text: "[Plan]",
        html: `<img src="${image}">`,
        replaces: { folder: saved.folder, uid: saved.uid },
      },
      [],
    );
    const { messages } = await listMessages(config, policy, { folder: saved.folder, page: 1, pageSize: 20 });
    expect(messages.find(({ uid }) => uid === withoutFile.uid)?.hasAttachments).toBe(false);
    await deleteDraft(config, policy, { folder: withoutFile.folder, uid: withoutFile.uid });
  });

  it("zapisuje, zastępuje i bezpiecznie usuwa wersje robocze z Bcc i załącznikiem", { timeout: 60_000 }, async () => {
    const fileContent = Buffer.from("Oferta PDF");
    const first = await saveDraft(
      config,
      policy,
      {
        to: [{ name: "Klient", address: "klient@acme.test" }],
        cc: [],
        bcc: [{ name: "Ewa", address: "ewa@acme.test" }],
        subject: "Oferta robocza",
        text: "Wersja pierwsza",
      },
      [{ filename: "oferta.txt", contentType: "text/plain", content: fileContent }],
    );
    expect(first.attachments).toHaveLength(1);
    const firstSummary = (
      await listMessages(config, policy, { folder: first.folder, page: 1, pageSize: 20 })
    ).messages.find((message) => message.uid === first.uid);
    expect(firstSummary).toMatchObject({ draft: true, seen: true });

    const openedFirst = await getMessage(config, policy, { folder: first.folder, uid: first.uid });
    expect(openedFirst.bcc).toEqual([{ name: "Ewa", address: "ewa@acme.test" }]);
    const firstFile = await getAttachments(config, policy, {
      folder: first.folder,
      uid: first.uid,
      ids: [first.attachments[0]!.id],
    });
    expect(firstFile[0]!.content.equals(fileContent)).toBe(true);

    // Zapis drugiej wersji z załącznikiem odczytanym z pierwszej i zastąpieniem poprzedniej
    const second = await saveDraft(
      config,
      policy,
      {
        to: [{ name: "Klient", address: "klient@acme.test" }],
        cc: [],
        bcc: [{ name: "Ewa", address: "ewa@acme.test" }],
        subject: "Oferta robocza",
        text: "Wersja druga",
        replaces: { folder: first.folder, uid: first.uid },
      },
      firstFile,
    );
    expect(second.uid).not.toBe(first.uid);
    const draftsAfterReplace = await listMessages(config, policy, { folder: second.folder, page: 1, pageSize: 20 });
    expect(draftsAfterReplace.messages.filter((message) => message.draft)).toHaveLength(1);
    expect(draftsAfterReplace.messages[0]?.uid).toBe(second.uid);
    const secondFile = await getAttachments(config, policy, {
      folder: second.folder,
      uid: second.uid,
      ids: [second.attachments[0]!.id],
    });
    expect(secondFile[0]!.content.equals(fileContent)).toBe(true);

    // Zwykła wiadomość w innym folderze i wiadomość bez flagi \Draft nie mogą zostać usunięte przez deleteDraft
    const inboxUid = await withImap(config, policy, async (client) => {
      const appended = await client.append("INBOX", "Subject: Zwykla\r\nFrom: jan@acme.test\r\n\r\nTresc");
      return appended ? appended.uid! : 0;
    });
    await expect(deleteDraft(config, policy, { folder: "INBOX", uid: inboxUid })).rejects.toMatchObject({
      code: "NOT_FOUND",
    });

    const nonDraftInDrafts = await withImap(config, policy, async (client) => {
      const appended = await client.append(second.folder, "Subject: Bez flagi\r\nFrom: jan@acme.test\r\n\r\nTresc", [
        "\\Seen",
      ]);
      return appended ? appended.uid! : 0;
    });
    await expect(deleteDraft(config, policy, { folder: second.folder, uid: nonDraftInDrafts })).rejects.toMatchObject({
      code: "NOT_FOUND",
    });

    await deleteDraft(config, policy, { folder: second.folder, uid: second.uid });
    const draftsAfterDelete = await listMessages(config, policy, { folder: second.folder, page: 1, pageSize: 20 });
    expect(draftsAfterDelete.messages.some((message) => message.uid === second.uid)).toBe(false);
    expect(draftsAfterDelete.messages.some((message) => message.uid === nonDraftInDrafts)).toBe(true);
  });

  it("zbiera podpowiedzi kontaktów z kopert Wysłanych i Odebranych", { timeout: 60_000 }, async () => {
    const mailUser = `kontakty-${randomUUID().slice(0, 8)}@acme.test`;
    const mailConfig: MailboxConfig = { ...config, email: mailUser };
    const raw = (headers: string[]) =>
      [
        ...headers,
        `Date: ${new Date().toUTCString()}`,
        "MIME-Version: 1.0",
        "Content-Type: text/plain",
        "",
        "Treść",
      ].join("\r\n");

    await withImap(mailConfig, policy, async (client) => {
      await client.mailboxCreate("Sent");
      await client.append(
        "Sent",
        raw([
          `From: Anna Kowalska <${mailUser}>`,
          "To: Ewa Nowak <ewa@biuro.test>",
          "Cc: Marek <marek@klient.test>",
          "Bcc: Tajny <tajny@acme.test>",
          "Subject: Faktura",
        ]),
        ["\\Seen"],
      );
      await client.append(
        "INBOX",
        raw([
          "From: Ola <ola@partner.test>",
          "Reply-To: Biuro <biuro@partner.test>",
          `To: ${mailUser}`,
          "Subject: Odpowiedz",
        ]),
      );
      await client.append(
        "INBOX",
        raw(["From: Automat <no-reply@serwis.test>", `To: ${mailUser}`, "Subject: Powiadomienie"]),
      );
      await client.append("INBOX", raw([`From: Ja <${mailUser}>`, `To: ${mailUser}`, "Subject: Do siebie"]));
    });

    const contacts = await listContacts(mailConfig, policy);
    const addresses = contacts.map((contact) => contact.address);
    expect(addresses.slice(0, 3).sort()).toEqual(["ewa@biuro.test", "marek@klient.test", "tajny@acme.test"]);
    expect(addresses.slice(3).sort()).toEqual(["biuro@partner.test", "ola@partner.test"]);
    expect(addresses).not.toContain("no-reply@serwis.test");
    expect(addresses).not.toContain(mailUser);
    expect(contacts.find((contact) => contact.address === "ewa@biuro.test")?.name).toBe("Ewa Nowak");
  });

  it("zbiera rozmowę z INBOX, Wysłanych i Archiwum bez duplikatów i bez obcego maila o tym samym temacie", async () => {
    const mailUser = `watki-${randomUUID().slice(0, 8)}@acme.test`;
    const mailConfig: MailboxConfig = { ...config, email: mailUser };
    const msg = (headers: string[], body: string, date: Date) =>
      [
        ...headers,
        `Date: ${date.toUTCString()}`,
        "MIME-Version: 1.0",
        'Content-Type: text/plain; charset="utf-8"',
        "",
        body,
      ].join("\r\n");

    const d1 = new Date(Date.UTC(2026, 11, 1, 9, 0));
    const d2 = new Date(Date.UTC(2026, 11, 1, 10, 0));
    const d3 = new Date(Date.UTC(2026, 11, 1, 11, 0));
    const d4 = new Date(Date.UTC(2026, 11, 1, 12, 0));

    let inboxReplyUid = 0;
    await withImap(mailConfig, policy, async (client) => {
      await client.mailboxCreate("Sent");
      await client.mailboxCreate("Archive");
      await client.mailboxCreate("Drafts");

      // Pierwsza wiadomość w Archiwum
      await client.append(
        "Archive",
        msg(
          [`From: Jan <jan@acme.test>`, `To: ${mailUser}`, "Subject: Dostawa", "Message-ID: <d-1@acme.test>"],
          "Kiedy dostawa?",
          d1,
        ),
        ["\\Seen"],
        d1,
      );
      // Własna odpowiedź w Wysłanych
      await client.append(
        "Sent",
        msg(
          [
            `From: Anna <${mailUser}>`,
            "To: Jan <jan@acme.test>",
            "Subject: Re: Dostawa",
            "Message-ID: <d-2@acme.test>",
            "In-Reply-To: <d-1@acme.test>",
            "References: <d-1@acme.test>",
          ],
          "W piątek rano.",
          d2,
        ),
        ["\\Seen"],
        d2,
      );
      // Odpowiedź Jana w INBOX
      const added = await client.append(
        "INBOX",
        msg(
          [
            "From: Jan <jan@acme.test>",
            `To: ${mailUser}`,
            "Subject: Re: Dostawa",
            "Message-ID: <d-3@acme.test>",
            "In-Reply-To: <d-2@acme.test>",
            "References: <d-1@acme.test> <d-2@acme.test>",
          ],
          "Pasuje, dziękuję.",
          d3,
        ),
        [],
        d3,
      );
      inboxReplyUid = added ? added.uid! : 0;

      // Duplikat drugiej wiadomości w Archiwum (powinien zostać pominięty)
      await client.append(
        "Archive",
        msg(
          [
            `From: Anna <${mailUser}>`,
            "To: Jan <jan@acme.test>",
            "Subject: Re: Dostawa",
            "Message-ID: <d-2@acme.test>",
            "In-Reply-To: <d-1@acme.test>",
            "References: <d-1@acme.test>",
          ],
          "W piątek rano.",
          d2,
        ),
        ["\\Seen"],
        d2,
      );
      // Niepowiązany mail o tym samym temacie
      await client.append(
        "INBOX",
        msg(
          ["From: Ewa <ewa@acme.test>", `To: ${mailUser}`, "Subject: Re: Dostawa", "Message-ID: <inne@acme.test>"],
          "Inna sprawa.",
          d4,
        ),
        [],
        d4,
      );
      // Wersja robocza w Drafts (nigdy nie wchodzi do rozmowy)
      await client.append(
        "Drafts",
        msg(
          [
            `From: Anna <${mailUser}>`,
            "To: Jan <jan@acme.test>",
            "Subject: Re: Dostawa",
            "Message-ID: <d-draft@acme.test>",
            "In-Reply-To: <d-3@acme.test>",
            "References: <d-1@acme.test> <d-2@acme.test> <d-3@acme.test>",
          ],
          "Szkic",
          d4,
        ),
        ["\\Draft", "\\Seen"],
        d4,
      );
    });

    const thread = await getThread(mailConfig, policy, { folder: "INBOX", uid: inboxReplyUid });
    expect(thread.map(({ messageId, folder }) => ({ messageId, folder }))).toEqual([
      { messageId: "<d-1@acme.test>", folder: "Archive" },
      { messageId: "<d-2@acme.test>", folder: "Sent" },
      { messageId: "<d-3@acme.test>", folder: "INBOX" },
    ]);
  });

  it(
    "czyta zaproszenie, wysyła odpowiedź REPLY do organizatora i pamięta ją na wiadomości",
    { timeout: 60_000 },
    async () => {
      const attendeeEmail = `anna-zap-${randomUUID().slice(0, 8)}@acme.test`;
      const organizerEmail = `jan-zap-${randomUUID().slice(0, 8)}@acme.test`;
      const attendeeConfig: MailboxConfig = { ...config, email: attendeeEmail, displayName: "Anna Nowak" };
      const organizerConfig: MailboxConfig = { ...config, email: organizerEmail, displayName: "Jan Kowalski" };

      const ics = [
        "BEGIN:VCALENDAR",
        "VERSION:2.0",
        "PRODID:-//Acme//Calendar//PL",
        "METHOD:REQUEST",
        "BEGIN:VEVENT",
        `UID:meeting-${randomUUID().slice(0, 8)}@acme.test`,
        "DTSTAMP:20261220T100000Z",
        "DTSTART;TZID=Europe/Warsaw:20261229T100000",
        "DTEND;TZID=Europe/Warsaw:20261229T110000",
        "SUMMARY:Przegląd kwartalny",
        `ORGANIZER;CN=Jan Kowalski:mailto:${organizerEmail}`,
        `ATTENDEE;CN=Anna Nowak;PARTSTAT=NEEDS-ACTION:mailto:${attendeeEmail}`,
        "END:VEVENT",
        "END:VCALENDAR",
      ].join("\r\n");

      const rawInvite = [
        `From: Jan Kowalski <${organizerEmail}>`,
        `To: Anna Nowak <${attendeeEmail}>`,
        "Subject: Zaproszenie: Przegląd kwartalny",
        `Date: ${new Date().toUTCString()}`,
        "Message-ID: <zap-1@acme.test>",
        "MIME-Version: 1.0",
        'Content-Type: multipart/mixed; boundary="INVBOUND"',
        "",
        "--INVBOUND",
        'Content-Type: text/plain; charset="utf-8"',
        "",
        "Zapraszam na przegląd.",
        "--INVBOUND",
        'Content-Type: text/calendar; method=REQUEST; charset="utf-8"',
        "",
        ics,
        "--INVBOUND--",
        "",
      ].join("\r\n");

      const inviteUid = await withImap(attendeeConfig, policy, async (client) => {
        const appended = await client.append("INBOX", rawInvite);
        return appended ? appended.uid! : 0;
      });

      const opened = await getMessage(attendeeConfig, policy, { folder: "INBOX", uid: inviteUid });
      expect(opened.invitation).toMatchObject({
        type: "request",
        title: "Przegląd kwartalny",
        canAnswer: true,
        answer: null,
      });
      // Część kalendarza bez nazwy pliku znika z listy załączników
      expect(opened.attachments).toEqual([]);
      expect(opened.hasAttachments).toBe(false);

      const sent = await answerInvitation(attendeeConfig, policy, {
        folder: "INBOX",
        uid: inviteUid,
        answer: "accepted",
      });
      expect(sent.messageId).toMatch(/@/);

      const replySummary = await waitFor(async () => {
        const page = await listMessages(organizerConfig, policy, { folder: "INBOX", page: 1, pageSize: 20 });
        return page.messages.find((item) => item.subject === "Zaakceptowano: Przegląd kwartalny");
      });
      const replyRaw = await getMessageSource(organizerConfig, policy, { folder: "INBOX", uid: replySummary.uid });
      expect(replyRaw.toString("utf8")).toMatch(/text\/calendar;[^\r\n]*method=REPLY/i);
      const reply = await getMessage(organizerConfig, policy, { folder: "INBOX", uid: replySummary.uid });
      expect(reply.invitation).toMatchObject({
        type: "reply",
        title: "Przegląd kwartalny",
        organizer: { address: organizerEmail, self: true },
        attendees: [{ status: "accepted", self: false }],
        canAnswer: false,
      });

      const reread = await getMessage(attendeeConfig, policy, { folder: "INBOX", uid: inviteUid });
      expect(reread.invitation?.answer).toBe("accepted");
    },
  );

  it("zwraca MAIL_CONNECTION_FAILED, gdy serwer nie odpowiada", async () => {
    await expect(verifyMailbox({ ...config, imap: { ...config.imap, port: 3999 } }, policy)).rejects.toMatchObject({
      code: "MAIL_CONNECTION_FAILED",
    });
  });
});
