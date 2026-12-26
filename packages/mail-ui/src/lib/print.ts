import {
  attachmentName,
  emlFileName,
  formatAddresses,
  formatSize,
  listedAttachments,
  readerDate,
} from "@aven/client/display";
import type { Message } from "@aven/contracts";
import { messageDocument } from "./html.js";

/** Łączny limit czasu na załadowanie strony druku i dekodowanie jej obrazów. */
const PRINT_WAIT_MS = 5_000;

const PRINT_STYLES = `
@page{margin:15mm}
:root{color-scheme:light!important;background:#ffffff!important}
html{overflow-y:visible!important}
body{background:#ffffff!important;color:#000000!important}
#aven-page{-webkit-print-color-adjust:exact;print-color-adjust:exact}
:where(#aven-page>div:not([style*="background"])){padding:0}
#aven-page img,#aven-page table{max-width:100%!important}
#aven-page img{height:auto!important}
.aven-print-header{color:#000000;background:#ffffff;break-inside:avoid;page-break-inside:avoid;break-after:avoid;page-break-after:avoid}
.aven-print-subject{margin:0 0 10px;font-size:18px;line-height:1.3;font-weight:700;color:#000000;overflow-wrap:anywhere}
.aven-print-meta{width:100%;border-collapse:collapse;table-layout:fixed;font-size:12px;line-height:1.5}
.aven-print-meta th{width:4.5em;text-align:left;vertical-align:top;font-weight:600;color:#333333;padding:2px 12px 2px 0;white-space:nowrap}
.aven-print-meta td{vertical-align:top;color:#000000;padding:2px 0;overflow-wrap:anywhere;word-break:break-word}
.aven-print-divider{border:0;border-top:1px solid #cccccc;margin:12px 0 16px;break-after:avoid;page-break-after:avoid}
.aven-print-plain{white-space:pre-wrap;overflow-wrap:anywhere;word-break:break-word;font-size:13px;line-height:1.6;color:#000000}
.aven-print-attachments{margin-top:20px;padding-top:12px;border-top:1px solid #cccccc;color:#000000;background:#ffffff;break-inside:avoid;page-break-inside:avoid}
.aven-print-attachments h2{margin:0 0 8px;font-size:13px;font-weight:600;color:#000000}
.aven-print-attachments ul{margin:0;padding-left:18px;font-size:12px;line-height:1.6}
.aven-print-attachments li{overflow-wrap:anywhere}
.aven-print-file-size{color:#555555}
`;

export interface PrintOptions {
  /** Czy osoba wcześniej zgodziła się na obrazy z internetu dla tej wiadomości. */
  remoteImages: boolean;
}

/** Tytuł druku (domyślna nazwa pliku PDF), oczyszczony tak jak nazwa `.eml`. */
export function printTitle(message: Pick<Message, "subject" | "uid">): string {
  return emlFileName(message.subject, message.uid).slice(0, -4);
}

/**
 * Cała strona HTML do druku: nagłówek, treść zbudowana przez `messageDocument` (z tym samym czyszczeniem i CSP,
 * czarno na białym) oraz lista nazw załączników bez ich zawartości.
 */
export function printDocument(message: Message, { remoteImages }: PrintOptions): string {
  const { page } = messageDocument(message.html ? message.html : "", {
    remoteImages: message.html ? remoteImages : false,
    colors: null,
  });
  // Składamy nagłówek i stopkę w osobnym dokumencie, żeby obrazy nie zaczęły się pobierać przed wstawieniem do ramki
  const doc = new DOMParser().parseFromString(page, "text/html");
  const bodyContainer = doc.getElementById("aven-page") ?? doc.body;

  if (!message.html) {
    const plain = doc.createElement("div");
    plain.className = "aven-print-plain";
    plain.textContent = message.text ?? "";
    bodyContainer.replaceChildren(plain);
  }

  for (const details of doc.querySelectorAll("details")) {
    details.setAttribute("open", "");
  }

  for (const existing of doc.head.querySelectorAll("title")) existing.remove();
  const title = doc.createElement("title");
  title.textContent = printTitle(message);
  doc.head.append(title);

  const style = doc.createElement("style");
  style.textContent = PRINT_STYLES;
  doc.head.append(style);

  const header = doc.createElement("header");
  header.className = "aven-print-header";

  const subject = doc.createElement("h1");
  subject.className = "aven-print-subject";
  subject.textContent = message.subject || "(bez tematu)";
  header.append(subject);

  const rows: readonly [string, string][] = [
    ["Od", message.from ? formatAddresses([message.from]) : ""],
    ["Do", message.to.length ? formatAddresses(message.to) : ""],
    ["DW", message.cc.length ? formatAddresses(message.cc) : ""],
    ["UDW", message.bcc.length ? formatAddresses(message.bcc) : ""],
    ["Data", message.date ? readerDate(message.date) : ""],
  ];
  const visibleRows = rows.filter(([, value]) => value.length > 0);
  if (visibleRows.length > 0) {
    const table = doc.createElement("table");
    table.className = "aven-print-meta";
    const tbody = doc.createElement("tbody");
    for (const [label, value] of visibleRows) {
      const tr = doc.createElement("tr");
      const th = doc.createElement("th");
      th.scope = "row";
      th.textContent = label;
      const td = doc.createElement("td");
      td.textContent = value;
      tr.append(th, td);
      tbody.append(tr);
    }
    table.append(tbody);
    header.append(table);
  }

  const divider = doc.createElement("hr");
  divider.className = "aven-print-divider";
  header.append(divider);

  bodyContainer.before(header);

  const attachments = listedAttachments(message);
  if (attachments.length > 0) {
    const section = doc.createElement("section");
    section.className = "aven-print-attachments";
    const heading = doc.createElement("h2");
    heading.textContent = "Załączniki";
    const list = doc.createElement("ul");
    for (const attachment of attachments) {
      const item = doc.createElement("li");
      const name = doc.createElement("span");
      name.className = "aven-print-file-name";
      name.textContent = attachmentName(attachment);
      const size = doc.createElement("span");
      size.className = "aven-print-file-size";
      size.textContent = `(${formatSize(attachment.size)})`;
      item.append(name, " ", size);
      list.append(item);
    }
    section.append(heading, list);
    bodyContainer.after(section);
  }

  return `<!doctype html>${doc.documentElement.outerHTML}`;
}

function waitAtMost(promise: Promise<unknown>, ms: number): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    promise.then(() => undefined),
    new Promise<void>((resolve) => {
      timer = setTimeout(resolve, ms);
    }),
  ]).finally(() => {
    if (timer !== undefined) clearTimeout(timer);
  });
}

let activeCleanup: (() => void) | null = null;

/**
 * Otwiera systemowe okno druku dla jednej wiadomości przez ukrytą ramkę poza ekranem (bez `display: none`,
 * bo Safari drukuje wtedy pustą stronę) i bez `allow-scripts`.
 */
export async function printMessage(message: Message, options: PrintOptions): Promise<void> {
  // Poprzednia ramka znika dopiero tutaj albo po `afterprint`, bo Safari wraca z `print()` od razu
  activeCleanup?.();

  const frame = document.createElement("iframe");
  frame.setAttribute("sandbox", "allow-same-origin allow-modals");
  frame.setAttribute("aria-hidden", "true");
  frame.tabIndex = -1;
  Object.assign(frame.style, {
    position: "fixed",
    left: "-9999px",
    top: "0",
    width: "800px",
    height: "600px",
    border: "0",
    opacity: "0",
    pointerEvents: "none",
  });

  let cancelled = false;
  let cleaned = false;
  let restoreTitle = () => {};

  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    cancelled = true;
    if (activeCleanup === cleanup) activeCleanup = null;
    frame.remove();
    restoreTitle();
  };
  activeCleanup = cleanup;

  const loaded = new Promise<void>((resolve) => {
    frame.addEventListener("load", () => resolve(), { once: true });
  });
  frame.srcdoc = printDocument(message, options);
  document.body.append(frame);

  const deadline = Date.now() + PRINT_WAIT_MS;
  await waitAtMost(loaded, deadline - Date.now());
  if (cancelled) return;

  const doc = frame.contentDocument;
  if (doc) {
    const images = [...doc.querySelectorAll("img")].map((image) =>
      typeof image.decode === "function" ? image.decode().catch(() => undefined) : Promise.resolve(),
    );
    if (images.length > 0) {
      await waitAtMost(Promise.allSettled(images), deadline - Date.now());
    }
  }
  if (cancelled) return;

  const win = frame.contentWindow;
  if (!win) {
    cleanup();
    return;
  }

  win.addEventListener("afterprint", cleanup, { once: true });
  // Nazwę pliku PDF Chrome bierze z tytułu karty, więc na czas drukowania jest nim temat wiadomości
  const previousTitle = document.title;
  const title = printTitle(message);
  document.title = title;
  restoreTitle = () => {
    window.removeEventListener("pointerdown", restoreTitle, true);
    window.removeEventListener("keydown", restoreTitle, true);
    if (document.title === title) document.title = previousTitle;
  };
  // Safari może nie zgłosić `afterprint` w ramce bez skryptów; temat nie zostaje wtedy w tytule karty
  window.addEventListener("pointerdown", restoreTitle, true);
  window.addEventListener("keydown", restoreTitle, true);

  try {
    win.focus();
    win.print();
  } catch {
    cleanup();
  }
}
