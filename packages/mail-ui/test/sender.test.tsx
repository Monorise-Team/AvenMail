/** „Od” w oknie pisania: wybór skrzynki, podpis i przeniesienie zaczętej wersji roboczej. */
import type { AvenClient } from "@aven/client";
import type { Draft } from "@aven/client/display";
import type { MailAccount } from "@aven/contracts";
import { ThemeProvider, TooltipProvider } from "@monorise-team/ui";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Composer } from "../src/components/Composer.js";
import { MailContext } from "../src/lib/context.js";
import type { OutgoingMessage, ReplyOrigin } from "../src/lib/outbox.js";
import { changePreferences } from "../src/lib/preferences.js";
import { richDraft, richNew } from "../src/lib/rich-drafts.js";
import { editorOf, writeContent } from "./editor.js";
import { EWA } from "./person.js";

const box = (id: string, email: string, signature: string | null): MailAccount => ({
  id,
  email,
  displayName: null,
  signature,
  username: null,
  imap: { host: "imap.acme.test", port: 993, security: "ssl" },
  smtp: { host: "smtp.acme.test", port: 465, security: "ssl" },
  createdAt: "2026-12-01T08:00:00.000Z",
});
const JAN = box("jan", "jan@acme.test", "<p>Jan Kowalski</p>");
const BIURO = box("biuro", "biuro@acme.test", "<p><strong>Biuro Acme</strong></p><p>tel. 600 000 000</p>");
const MAGAZYN = box("magazyn", "magazyn@acme.test", null);

const saveDraft = vi.fn<AvenClient["mail"]["saveDraft"]>();
const deleteDraft = vi.fn<AvenClient["mail"]["deleteDraft"]>();
const attachment = vi.fn<AvenClient["mail"]["attachment"]>();
const onSend = vi.fn<(message: OutgoingMessage) => void>();
const onDraftRemoved = vi.fn();

function Dock({ draft, kind }: { draft: Draft; kind?: ReplyOrigin["kind"] }) {
  const [id, setId] = useState("jan");
  const senders = [JAN, BIURO, MAGAZYN];
  return (
    <Composer
      person={EWA}
      account={senders.find((sender) => sender.id === id)!}
      senders={senders}
      kind={kind}
      draft={draft}
      onSend={onSend}
      onClose={vi.fn()}
      onSenderChange={setId}
      onDraftRemoved={onDraftRemoved}
    />
  );
}

function open(draft: Draft = richNew(JAN), kind?: ReplyOrigin["kind"]) {
  const client = {
    mail: { saveDraft, deleteDraft, attachment, contacts: () => Promise.resolve([]) },
  } as unknown as AvenClient;
  render(
    <ThemeProvider>
      <MailContext value={{ client, platform: "web", saveFile: vi.fn() }}>
        <QueryClientProvider client={new QueryClient()}>
          <TooltipProvider>
            <Dock draft={draft} kind={kind} />
          </TooltipProvider>
        </QueryClientProvider>
      </MailContext>
    </ThemeProvider>,
  );
}

const sender = () => screen.getByRole("button", { name: /^Od: / });
const content = () => editorOf(screen.getByLabelText("Treść")).getHTML();

async function choose(email: string) {
  fireEvent.keyDown(sender(), { key: "Enter" });
  fireEvent.click(await screen.findByRole("menuitemcheckbox", { name: email }));
  await act(async () => {});
}

beforeEach(() => {
  vi.clearAllMocks();
  changePreferences({ undoSeconds: 0 });
  deleteDraft.mockResolvedValue(null);
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
});

describe("skrzynka, z której wychodzi wiadomość", () => {
  it("podmienia podpis i wysyła z wybranej skrzynki, a sama zmiana niczego nie zapisuje", async () => {
    open(richNew(JAN, { to: "ewa@klient.test" }));
    await choose("biuro@acme.test");

    expect(sender()).toHaveTextContent("Od: biuro@acme.test");
    expect(content()).toBe("<p></p><p></p><p><strong>Biuro Acme</strong></p><p>tel. 600 000 000</p>");
    fireEvent.click(screen.getByRole("button", { name: "Wyślij" }));
    expect(onSend.mock.calls[0]![0].accountId).toBe("biuro");
    await expect(onSend.mock.calls[0]![0].prepared).resolves.toMatchObject({ unsaved: false });
    expect(saveDraft).not.toHaveBeenCalled();
  });

  it("dopisuje i zdejmuje podpis, gdy ma go tylko jedna ze skrzynek", async () => {
    open(richNew(JAN, { text: "Dzień dobry" }));
    await choose("magazyn@acme.test");
    expect(content()).toBe("<p>Dzień dobry</p><p></p>");
    await choose("jan@acme.test");
    expect(content()).toBe("<p>Dzień dobry</p><p></p><p>Jan Kowalski</p>");
  });

  it("nie rusza podpisu, który osoba zmieniła", async () => {
    open();
    writeContent(screen.getByLabelText("Treść"), "<p>Cześć</p><p>Janek</p>");
    await choose("biuro@acme.test");
    expect(content()).toBe("<p>Cześć</p><p>Janek</p>");
  });

  it("przenosi zapisaną wersję z plikiem: najpierw zapis w nowej skrzynce, potem usunięcie z poprzedniej", async () => {
    const saved = { folder: "Drafts", uid: 4 };
    attachment.mockResolvedValue(new TextEncoder().encode("oferta").buffer as ArrayBuffer);
    saveDraft.mockResolvedValue({
      folder: "Robocze",
      uid: 9,
      attachments: [{ id: "1", filename: "oferta.pdf", contentType: "application/pdf", size: 6, inline: false }],
    });
    open(
      richDraft({
        ...richNew(JAN, { to: "ewa@klient.test", subject: "Oferta" }),
        saved,
        attachments: [{ name: "oferta.pdf", size: 6, ref: { ...saved, id: "2" } }],
      }),
    );
    await choose("biuro@acme.test");
    await waitFor(() => expect(sender()).toHaveTextContent("Od: biuro@acme.test"));

    expect(attachment).toHaveBeenCalledWith("jan", "Drafts", 4, "2");
    const [target, input, files] = saveDraft.mock.calls[0]!;
    expect(target).toBe("biuro");
    expect(input).toMatchObject({ subject: "Oferta", attachments: [], replaces: undefined });
    expect(files![0]).toMatchObject({ name: "oferta.pdf", type: "application/pdf", size: 6 });
    expect(deleteDraft).toHaveBeenCalledExactlyOnceWith("jan", saved);
    expect(saveDraft.mock.invocationCallOrder[0]).toBeLessThan(deleteDraft.mock.invocationCallOrder[0]!);
    expect(onDraftRemoved).toHaveBeenCalledWith(saved);
  });

  it("po błędzie zapisu wiadomość zostaje w dotychczasowej skrzynce razem z podpisem", async () => {
    saveDraft.mockRejectedValue(new Error("offline"));
    open(richDraft({ ...richNew(JAN, { subject: "Oferta" }), saved: { folder: "Drafts", uid: 4 } }));
    await choose("biuro@acme.test");

    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(sender()).toHaveTextContent("Od: jan@acme.test");
    expect(content()).toContain("Jan Kowalski");
    expect(deleteDraft).not.toHaveBeenCalled();
  });

  it("odpowiedź zawsze wychodzi ze skrzynki, do której przyszła wiadomość", () => {
    open(richNew(JAN), "reply");
    expect(screen.queryByRole("button", { name: /^Od: / })).not.toBeInTheDocument();
    expect(screen.getByText("Od: jan@acme.test")).toBeInTheDocument();
  });
});
