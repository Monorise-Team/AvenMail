/**
 * Silnik na prawdziwym serwerze poczty (GreenMail: `pnpm mail:test-server` albo usługa w CI).
 * Bez zmiennej AVEN_TEST_IMAP_HOST testy się pomijają.
 */
import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  appendToSent,
  deleteDraft,
  deleteMessage,
  getAttachments,
  getMessage,
  getMessageDetails,
  getMessageSource,
  listFolders,
  listMessages,
  moveMessage,
  saveDraft,
  searchMessages,
  sendMessage,
  setFlags,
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

    await setFlags(config, policy, { folder: "INBOX", uid: summary.uid, seen: true, flagged: true });
    const after = await listMessages(config, policy, { folder: "INBOX", page: 1, pageSize: 20 });
    expect(after.messages.find((m) => m.uid === summary.uid)).toMatchObject({ seen: true, flagged: true });

    await withImap(config, policy, (client) => client.mailboxCreate("Klienci").then(() => undefined));
    await moveMessage(config, policy, { folder: "INBOX", uid: summary.uid, to: "Klienci" });
    const folders = await listFolders(config, policy);
    expect(folders.find((folder) => folder.path === "Klienci")?.total).toBe(1);
    expect(folders[0]?.role).toBe("inbox");

    const moved = await listMessages(config, policy, { folder: "Klienci", page: 1, pageSize: 20 });
    const result = await deleteMessage(config, policy, { folder: "Klienci", uid: moved.messages[0]!.uid });
    expect(result.permanently).toBe(true);

    expect(await appendToSent(config, policy, sent.raw)).toBe(false);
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
        `Subject: ${subject}`,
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
      query: "is:read from:partner.test",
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
    });
    expect(details.mailer).toBe("TestMailer/1.0");

    const source = await getMessageSource(config, policy, { folder, uid: uids[0] });
    expect(source.toString("utf8")).toContain("Faktura grudzień");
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

  it("zwraca MAIL_CONNECTION_FAILED, gdy serwer nie odpowiada", async () => {
    await expect(verifyMailbox({ ...config, imap: { ...config.imap, port: 3999 } }, policy)).rejects.toMatchObject({
      code: "MAIL_CONNECTION_FAILED",
    });
  });
});
