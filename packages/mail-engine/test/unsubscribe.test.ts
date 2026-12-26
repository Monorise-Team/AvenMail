import { createServer, type IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { STRICT_POLICY, unsubscribeOptions } from "../src/index.js";
import { sendUnsubscribeRequest } from "../src/unsubscribe.js";

const LOCAL_POLICY = { allowPrivateHosts: true, allowInsecure: true };
const ONE_CLICK = "List-Unsubscribe-Post: List-Unsubscribe=One-Click";

const options = (...headers: string[]) =>
  unsubscribeOptions(
    ["From: Sklep <news@sklep.test>", ...headers, "", "Treść"].join("\r\n"),
    "imap.acme.test",
    STRICT_POLICY,
  );

describe("sposoby wypisania się z nagłówków", () => {
  it("podaje je od najwygodniejszego, także z zawiniętego nagłówka", () => {
    expect(
      options(
        "List-Unsubscribe: <mailto:wypisz@sklep.test?subject=x>,\r\n <https://news.sklep.test/u?\r\n id=1&t=a>",
        ONE_CLICK,
      ),
    ).toEqual([
      { type: "request", host: "news.sklep.test" },
      { type: "mail", url: "mailto:wypisz@sklep.test?subject=x" },
      { type: "page", host: "news.sklep.test", url: "https://news.sklep.test/u?id=1&t=a" },
    ]);
  });

  it("bez zgody nadawcy na jedną prośbę zostaje strona", () => {
    const page = { type: "page", host: "sklep.test", url: "https://sklep.test/u" };
    expect(options("List-Unsubscribe: <https://sklep.test/u>")).toEqual([page]);
    expect(options("List-Unsubscribe: <https://sklep.test/u>", "List-Unsubscribe-Post: tak")).toEqual([page]);
  });

  it.each(["http://sklep.test/u", "https://sklep.test:8443/u"])("serwer nie wyśle prośby na %s", (url) =>
    expect(options(`List-Unsubscribe: <${url}>`, ONE_CLICK)).toEqual([{ type: "page", host: "sklep.test", url }]),
  );

  it.each([
    "https://169.254.169.254/latest",
    "https://2130706433/",
    "https://[::1]/",
    "https://anna:haslo@sklep.test/u",
    "javascript:alert(1)",
    "file:///etc/passwd",
    "mailto:?subject=x",
    `https://sklep.test/${"a".repeat(5_000)}`,
  ])("pomija adres %.40s", (url) => expect(options(`List-Unsubscribe: <${url}>`, ONE_CLICK)).toEqual([]));

  it("nic nie proponuje, gdy serwer skrzynki wykrył podszywanie się pod nadawcę", () => {
    const unsubscribe = ["List-Unsubscribe: <https://sklep.test/u>", ONE_CLICK];
    expect(options("Authentication-Results: mx.acme.test; dmarc=fail header.from=sklep.test", ...unsubscribe)).toEqual(
      [],
    );
    expect(
      options("Authentication-Results: mx.acme.test; dmarc=pass header.from=sklep.test", ...unsubscribe),
    ).toHaveLength(2);
    // Wynik dopisany przez kogoś innego niż serwer skrzynki nic nie znaczy
    expect(
      options("Authentication-Results: mx.obcy.test; dmarc=fail header.from=sklep.test", ...unsubscribe),
    ).toHaveLength(2);
  });
});

describe("prośba o wypisanie", () => {
  let stop: (() => void) | undefined;
  afterEach(() => stop?.());

  async function sender(status: number, headers: Record<string, string> = {}) {
    const received: { request: IncomingMessage; body: string }[] = [];
    const server = createServer((request, response) => {
      let body = "";
      request.on("data", (chunk: Buffer) => (body += chunk.toString()));
      request.on("end", () => {
        received.push({ request, body });
        response.writeHead(status, headers).end("odpowiedź");
      });
    });
    await new Promise<void>((resolve) => server.listen(0, resolve));
    stop = () => server.close();
    return { received, url: new URL(`http://localhost:${(server.address() as AddressInfo).port}/u?id=1`) };
  }

  it("ma stałą treść i nie zdradza niczego o osobie", async () => {
    const { received, url } = await sender(202);
    await sendUnsubscribeRequest(url, LOCAL_POLICY);
    expect(received).toHaveLength(1);
    const { request, body } = received[0]!;
    expect([request.method, request.url, body]).toEqual(["POST", "/u?id=1", "List-Unsubscribe=One-Click"]);
    expect(request.headers).toEqual({
      host: url.host,
      connection: "close",
      "content-type": "application/x-www-form-urlencoded",
      "content-length": "26",
      "user-agent": "AvenMail",
    });
  });

  it("nie idzie za przekierowaniem i nie uznaje błędu za wypisanie", async () => {
    const redirect = await sender(302, { location: "/dalej" });
    await expect(sendUnsubscribeRequest(redirect.url, LOCAL_POLICY)).rejects.toMatchObject({
      code: "UNSUBSCRIBE_FAILED",
    });
    expect(redirect.received).toHaveLength(1);
    stop?.();
    const broken = await sender(500);
    await expect(sendUnsubscribeRequest(broken.url, LOCAL_POLICY)).rejects.toMatchObject({
      code: "UNSUBSCRIBE_FAILED",
    });
  });

  it("na produkcji nie łączy się z domeną, która wskazuje na sieć prywatną", async () => {
    const { received, url } = await sender(200);
    await expect(sendUnsubscribeRequest(url, STRICT_POLICY)).rejects.toMatchObject({ code: "UNSUBSCRIBE_FAILED" });
    expect(received).toHaveLength(0);
  });
});
