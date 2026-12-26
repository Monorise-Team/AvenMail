import type { AvenClient } from "@aven/client";
import type { Message } from "@aven/contracts";
import { ThemeProvider, ToastProvider } from "@monorise-team/ui";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MessageContent } from "../src/components/MessageContent.js";
import { MailContext } from "../src/lib/context.js";
import { suspiciousLinks } from "../src/lib/link-check.js";

const baseMessage = (overrides: Partial<Message>): Message =>
  ({
    uid: 42,
    messageId: "<42@acme.test>",
    inReplyTo: null,
    references: [],
    subject: "Wiadomość testowa",
    from: { name: "Nadawca", address: "nadawca@acme.test" },
    to: [{ name: "Anna Nowak", address: "anna@acme.test" }],
    cc: [],
    bcc: [],
    replyTo: [],
    date: "2026-12-20T10:00:00.000Z",
    seen: true,
    flagged: false,
    answered: false,
    draft: false,
    hasAttachments: false,
    preview: "",
    size: 512,
    text: null,
    html: null,
    attachments: [],
    ...overrides,
  }) as Message;

function renderMessage(message: Message) {
  const queryClient = new QueryClient();
  const client = { mail: {} } as unknown as AvenClient;
  return render(
    <ThemeProvider>
      <ToastProvider>
        <QueryClientProvider client={queryClient}>
          <MailContext value={{ client, platform: "web", saveFile: async () => null }}>
            <MessageContent accountId="box" folder="INBOX" message={message} originalColors={false} />
          </MailContext>
        </QueryClientProvider>
      </ToastProvider>
    </ThemeProvider>,
  );
}

beforeEach(() => {
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("ostrzeganie o podejrzanych linkach w wiadomości", () => {
  it("pokazuje nieusuwalny baner ostrzegawczy dla przykładu www.mbank.pl", () => {
    renderMessage(
      baseMessage({
        html: '<p>Sprawdź konto: <a href="https://zla.test/login">www.mbank.pl</a></p>',
      }),
    );

    const alert = screen.getByRole("alert");
    expect(within(alert).getByText("Uważaj na linki w tej wiadomości")).toBeInTheDocument();
    expect(within(alert).getByText("„www.mbank.pl” prowadzi do zla.test")).toBeInTheDocument();
    expect(within(alert).queryByRole("button")).not.toBeInTheDocument();
  });

  it("nie pokazuje banera dla zwykłego newslettera ani zwykłego tekstu", () => {
    const newsletter = renderMessage(
      baseMessage({
        html: [
          '<p><a href="https://click.mailer.test/?url=https%3A%2F%2Fwww.acme.com%2Foferta">www.acme.com</a></p>',
          '<p><a href="https://sklep.acme.com/nowosci">Zobacz ofertę</a></p>',
          '<p><a href="https://cdn.acme.com/katalog.pdf">katalog.pdf</a></p>',
        ].join(""),
      }),
    );
    expect(screen.queryByText("Uważaj na linki w tej wiadomości")).not.toBeInTheDocument();
    newsletter.unmount();

    renderMessage(baseMessage({ html: null, text: "Odwiedź https://acme.test/oferta" }));
    expect(screen.queryByText("Uważaj na linki w tej wiadomości")).not.toBeInTheDocument();
  });

  it("zbiera alt obrazu jako tekst linku i skraca listę powyżej trzech pozycji", () => {
    renderMessage(
      baseMessage({
        html: [
          '<a href="https://zla1.test/"><img src="https://cdn.test/a.png" alt="www.mbank.pl"></a>',
          '<a href="https://zla2.test/">www.pko.pl</a>',
          '<a href="https://zla3.test/">www.ing.pl</a>',
          '<a href="https://zla4.test/">www.pekao.pl</a>',
          '<a href="https://zla5.test/">www.alior.pl</a>',
        ].join(""),
      }),
    );

    const alert = screen.getByRole("alert");
    expect(within(alert).getByText("„www.mbank.pl” prowadzi do zla1.test")).toBeInTheDocument();
    expect(within(alert).getByText("„www.pko.pl” prowadzi do zla2.test")).toBeInTheDocument();
    expect(within(alert).getByText("„www.ing.pl” prowadzi do zla3.test")).toBeInTheDocument();
    expect(within(alert).getByText("i jeszcze 2")).toBeInTheDocument();
  });

  it("nie pobiera obrazów z internetu i nie przenosi węzłów do dokumentu podczas sprawdzania", () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const adoptSpy = vi.spyOn(document, "adoptNode");
    const importSpy = vi.spyOn(document, "importNode");
    const imageSpy = vi.fn();
    vi.stubGlobal("Image", imageSpy);

    const warnings = suspiciousLinks({
      html: '<p><img src="https://sledz.test/pixel.png" alt="baner"><a href="https://zla.test/">www.mbank.pl</a></p>',
    });

    expect(warnings).toEqual([{ text: "www.mbank.pl", host: "zla.test", reason: "other-address" }]);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(adoptSpy).not.toHaveBeenCalled();
    expect(importSpy).not.toHaveBeenCalled();
    expect(imageSpy).not.toHaveBeenCalled();
    expect(document.querySelector("img")).toBeNull();
  });
});
