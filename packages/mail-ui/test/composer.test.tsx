/** Pisanie z formatowaniem: pasek narzędzi, link, cytat pod treścią i to, co wychodzi na serwer. */
import type { AvenClient } from "@aven/client";
import { draftFromMessage, emptyDraft, type Draft } from "@aven/client/display";
import type { Message } from "@aven/contracts";
import { ThemeProvider, TooltipProvider } from "@monorise-team/ui";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Composer } from "../src/components/Composer.js";
import { MailContext } from "../src/lib/context.js";
import type { OutgoingMessage } from "../src/lib/outbox.js";
import { changePreferences } from "../src/lib/preferences.js";
import { richDraft, richForward, richNew, richReply } from "../src/lib/rich-drafts.js";
import { editorOf, writeContent } from "./editor.js";
import { EWA } from "./person.js";

const newsletter: Message = {
  uid: 7,
  messageId: "<7@beta.test>",
  subject: "Oferta",
  from: { name: "Marta", address: "marta@beta.test" },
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
  hasAttachments: false,
  size: 1,
  inReplyTo: null,
  references: [],
  html: '<table bgcolor="#ffeecc"><tr><td>Cena: <b>100 zł</b></td></tr></table>',
  text: "Cena: 100 zł",
  attachments: [],
};

const JAN = { email: "jan@acme.test", signature: null };

const onSend = vi.fn<(message: OutgoingMessage) => void>();

function open(draft: Partial<Draft>) {
  const client = { mail: { saveDraft: vi.fn(), deleteDraft: vi.fn() } } as unknown as AvenClient;
  render(
    <ThemeProvider>
      <MailContext value={{ client, platform: "web", saveFile: vi.fn() }}>
        <QueryClientProvider client={new QueryClient()}>
          <TooltipProvider>
            <Composer
              person={EWA}
              account={{ id: "box", email: "jan@acme.test", displayName: null, signature: null }}
              draft={richDraft({ ...emptyDraft, to: "anna@acme.test", ...draft })}
              onSend={onSend}
              onClose={vi.fn()}
            />
          </TooltipProvider>
        </QueryClientProvider>
      </MailContext>
    </ThemeProvider>,
  );
  return screen.getByLabelText("Treść");
}

const click = (name: string) => fireEvent.click(screen.getByRole("button", { name }));

/** Treść, którą „Wyślij” oddaje do wysyłki. */
async function sentHtml(): Promise<string> {
  click("Wyślij");
  const { draft } = await onSend.mock.calls.at(-1)![0].prepared;
  return draft.html!;
}

beforeEach(() => {
  onSend.mockClear();
  changePreferences({ undoSeconds: 0 });
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
});

describe("treść z formatowaniem", () => {
  it("przyciski zmieniają zaznaczony tekst i pokazują, co jest włączone", async () => {
    const text = open({});
    writeContent(text, "<p>Ważne</p><p>Jeden</p>");
    act(() => void editorOf(text).commands.setTextSelection({ from: 1, to: 6 }));
    click("Pogrubienie");
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Pogrubienie" })).toHaveAttribute("aria-pressed", "true"),
    );
    act(() => void editorOf(text).commands.setTextSelection(9));
    click("Lista punktowana");
    const html = await sentHtml();
    expect(html).toContain('<p style="margin:0"><strong>Ważne</strong></p>');
    expect(html).toMatch(/<ul style="[^"]+"><li><p style="margin:0">Jeden<\/p><\/li><\/ul>/);
  });

  it("zwykły tekst na start, np. z linku mailto, jest treścią, a nie znacznikami", async () => {
    const text = open({ text: "Dzień dobry,\n<b>oferta</b>" });
    expect(text).toHaveTextContent("Dzień dobry,<b>oferta</b>");
    expect(await sentHtml()).toContain("&lt;b&gt;oferta&lt;/b&gt;");
  });

  it("okno linku sprawdza adres i nie wysyła wiadomości", async () => {
    const text = open({});
    click("Link");
    const dialog = await screen.findByRole("dialog", { name: "Wstaw link" });
    const field = within(dialog).getByLabelText("Adres strony albo e-mail");
    fireEvent.change(field, { target: { value: "javascript:alert(1)" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Wstaw" }));
    expect(within(dialog).getByText(/To nie wygląda na adres/)).toBeInTheDocument();
    fireEvent.change(field, { target: { value: "acme.com/oferta" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Wstaw" }));
    await waitFor(() =>
      expect(within(text).getByText("acme.com/oferta")).toHaveAttribute("href", "https://acme.com/oferta"),
    );
    expect(onSend).not.toHaveBeenCalled();
  });

  it("Ctrl + Enter wysyła i nie dodaje wiersza, a wklejony obraz z internetu nie zostaje w treści", async () => {
    const text = open({});
    writeContent(text, '<p>Cześć<img src="https://zle.test/a.png"></p>');
    fireEvent.keyDown(text, { key: "Enter", ctrlKey: true });
    expect(onSend).toHaveBeenCalledTimes(1);
    const { draft } = await onSend.mock.calls[0]![0].prepared;
    expect(draft.html).toContain('<p style="margin:0">Cześć</p></div>');
  });
});

describe("podpis skrzynki", () => {
  const signed = {
    ...JAN,
    signature: '<p><strong>Jan</strong></p><p>Acme<img src="https://zle.test/a.png"><script>alert(1)</script></p>',
  };

  it("jest pod pustym miejscem na treść, bez skryptów i obrazów z internetu", async () => {
    const text = open(richNew(signed, { to: "anna@acme.test", text: "Dzień dobry" }));
    expect(editorOf(text).getHTML()).toBe("<p>Dzień dobry</p><p></p><p><strong>Jan</strong></p><p>Acme</p>");
    expect(await sentHtml()).not.toMatch(/zle\.test|alert/);
  });

  it("w odpowiedzi stoi nad cytatem, a pisanie zaczyna się nad nim", () => {
    const text = open(richReply(newsletter, signed, false));
    expect(screen.getByRole("region", { name: "Cytowana wiadomość" })).toBeInTheDocument();
    act(() => void editorOf(text).commands.insertContent("Biorę dwie"));
    expect(editorOf(text).getHTML()).toBe("<p>Biorę dwie</p><p></p><p><strong>Jan</strong></p><p>Acme</p>");
  });
});

describe("cytat pod treścią", () => {
  const reply = richReply(newsletter, JAN, false);

  it("wychodzi z wyglądem oryginału, a po ponownym otwarciu nadal jest osobno", async () => {
    const text = open(reply);
    expect(screen.getByRole("region", { name: "Cytowana wiadomość" })).toBeInTheDocument();
    writeContent(text, "<p>Biorę <em>dwie</em></p>");
    const html = await sentHtml();
    expect(html).toMatch(/<em>dwie<\/em>.*class="aven-quote".*Marta.*<table bgcolor="#ffeecc">.*<b>100 zł<\/b>/s);
  });

  it("wersja robocza otwiera się z tą samą treścią i cytatem", async () => {
    const html = `<div><p>Biorę <em>dwie</em></p><p><br></p></div><div class="aven-quote"><table bgcolor="#ffeecc"><tbody><tr><td>Cena</td></tr></tbody></table></div>`;
    const text = open(draftFromMessage({ ...newsletter, draft: true, html }, "Drafts"));
    expect(editorOf(text).getHTML()).toBe("<p>Biorę <em>dwie</em></p><p></p>");
    writeContent(text, "<p>Biorę trzy</p>");
    expect(await sentHtml()).toMatch(/Biorę trzy.*class="aven-quote"><div><table bgcolor="#ffeecc">/s);
  });

  it("da się usunąć albo wstawić do treści", async () => {
    const text = open(reply);
    click("Wstaw do treści");
    expect(screen.queryByRole("region", { name: "Cytowana wiadomość" })).toBeNull();
    expect(text).toHaveTextContent("Cena: 100 zł");
    expect(await sentHtml()).not.toContain("aven-quote");
  });

  it("usunięty nie wychodzi", async () => {
    open(reply);
    click("Usuń cytat");
    expect(await sentHtml()).not.toMatch(/Cena|aven-quote/);
  });

  it("przekazanie dalej ma dane oryginału, a obrazy za duże na treść idą jako pliki", () => {
    const picture = `<img alt="Plan" src="data:image/png;base64,${"A".repeat(3_100_000)}">`;
    const inline = { id: "2", filename: "plan.png", contentType: "image/png", size: 9, inline: true };
    const small = richForward({ ...newsletter, attachments: [inline] }, "INBOX", JAN);
    expect(small.html).toMatch(/Marta.*Oferta.*<table bgcolor="#ffeecc">/s);
    expect(small.attachments).toEqual([]);
    const large = richForward({ ...newsletter, html: picture, attachments: [inline] }, "INBOX", JAN);
    expect(large.html).toContain("Plan");
    expect(large.html).not.toContain("data:image");
    expect(large.attachments).toEqual([{ name: "plan.png", size: 9, ref: { folder: "INBOX", uid: 7, id: "2" } }]);
  });
});
