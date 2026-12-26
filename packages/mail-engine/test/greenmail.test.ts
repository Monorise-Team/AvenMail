/**
 * Silnik na prawdziwym serwerze poczty (GreenMail: `pnpm mail:test-server` albo usługa w CI).
 * Bez zmiennej AVEN_TEST_IMAP_HOST testy się pomijają.
 */
import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  appendToSent,
  deleteMessage,
  getAttachments,
  getMessage,
  listFolders,
  listMessages,
  moveMessage,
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

  it("zwraca MAIL_CONNECTION_FAILED, gdy serwer nie odpowiada", async () => {
    await expect(verifyMailbox({ ...config, imap: { ...config.imap, port: 3999 } }, policy)).rejects.toMatchObject({
      code: "MAIL_CONNECTION_FAILED",
    });
  });
});
