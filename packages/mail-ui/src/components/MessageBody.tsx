"use client";

import { isMailto, UNCONFIRMED_SENDER_MESSAGE } from "@aven/client/display";
import { fontScale, resolveColors } from "@monorise-team/tokens";
import { Button, cn, useTheme } from "@monorise-team/ui";
import { Image as ImageIcon } from "lucide-react";
import { useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import { messageDocument } from "../lib/html.js";
import type { MessageImages } from "../lib/trusted-senders.js";

/** Szerokie newslettery zmniejszamy najwyżej do tylu, a resztę można przesunąć w bok. */
const SMALLEST_ZOOM = 0.4;
const FONT_SIZE = 14;

/**
 * Dopasowuje ramkę do treści: szeroka wiadomość się zmniejsza, a wysokość jest taka jak treść, więc przewija się
 * cała karta, a nie ramka w środku. Mierzymy z zewnątrz, bo w ramce nie działają żadne skrypty.
 */
function fitFrame(frame: HTMLIFrameElement): void {
  const root = frame.contentDocument?.documentElement;
  const body = frame.contentDocument?.body;
  const page = body?.firstElementChild;
  if (!root || !body || !(page && "style" in page)) return;
  const style = page.style as CSSStyleDeclaration;
  style.setProperty("zoom", "1");
  const available = root.clientWidth;
  if (available > 0 && root.scrollWidth > available) {
    style.setProperty("zoom", String(Math.max(SMALLEST_ZOOM, available / root.scrollWidth)));
  }
  // Miejsce na poziomy pasek przewijania, gdy treść nadal się nie mieści
  const scrollbar = root.scrollWidth > root.clientWidth + 1 ? 16 : 0;
  frame.style.height = `${Math.ceil(body.getBoundingClientRect().height) + scrollbar}px`;
}

/** Klawisz naciśnięty w treści wiadomości trafia do skrótów aplikacji tak, jakby ramki nie było. */
function forwardKey(frame: HTMLIFrameElement, event: KeyboardEvent): void {
  const { key, code, ctrlKey, metaKey, shiftKey, altKey, repeat } = event;
  const copy = new KeyboardEvent("keydown", {
    ...{ key, code, ctrlKey, metaKey, shiftKey, altKey, repeat },
    bubbles: true,
    cancelable: true,
  });
  if (!frame.dispatchEvent(copy)) event.preventDefault();
}

/**
 * Ramka bez skryptów. `allow-same-origin` pozwala aplikacji zmierzyć treść; wiadomość nic z tego nie ma, bo bez
 * `allow-scripts` nie uruchomi żadnego kodu, a DOMPurify i CSP i tak usuwają skrypty. Kliknięcia i klawisze z ramki
 * słyszą Chrome i Firefox. Safari i aplikacja na Maca ich nie przekazują, więc tam link `mailto:` otwiera program
 * pocztowy z systemu, a skróty działają po kliknięciu poza treścią.
 */
function MessageFrame({
  page,
  paper,
  mode,
  onMailto,
}: {
  page: string;
  paper: boolean;
  mode: "light" | "dark";
  onMailto?: (href: string) => void;
}) {
  const frameRef = useRef<HTMLIFrameElement>(null);
  const onClick = useEffectEvent((event: MouseEvent) => {
    // Element z ramki należy do innego okna, więc `instanceof Element` go nie rozpozna
    const href = (event.target as Element | null)?.closest?.("a[href]")?.getAttribute("href");
    if (!onMailto || !href || !isMailto(href)) return;
    event.preventDefault();
    onMailto(href);
  });

  useEffect(() => {
    const frame = frameRef.current;
    if (!frame) return;
    let scheduled = 0;
    const click = (event: MouseEvent) => onClick(event);
    const keydown = (event: KeyboardEvent) => forwardKey(frame, event);
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(scheduled);
      scheduled = requestAnimationFrame(() => fitFrame(frame));
    });
    // Każda zmiana `srcDoc` to nowa strona, więc po wczytaniu mierzymy i obserwujemy ją od nowa
    const start = () => {
      observer.disconnect();
      fitFrame(frame);
      observer.observe(frame);
      const content = frame.contentDocument?.body?.firstElementChild;
      if (content) observer.observe(content);
      frame.contentDocument?.addEventListener("click", click);
      frame.contentDocument?.addEventListener("keydown", keydown);
    };
    frame.addEventListener("load", start);
    start();
    return () => {
      frame.removeEventListener("load", start);
      cancelAnimationFrame(scheduled);
      observer.disconnect();
    };
  }, []);

  return (
    <iframe
      ref={frameRef}
      title="Treść wiadomości"
      sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox"
      srcDoc={page}
      className={cn("block h-24 w-full shrink-0 border-0", paper && "rounded-row bg-white")}
      // Ten sam tryb co strona w środku, bo inaczej przeglądarka zamalowuje przezroczystą ramkę
      style={{ colorScheme: paper ? "light" : mode }}
    />
  );
}

/** Treść HTML w kolorach karty albo, na życzenie, w oryginalnych na białej kartce; obrazy z internetu dopiero po zgodzie. */
export function MessageBody({
  html,
  originalColors,
  foldHistory,
  images,
  onMailto,
}: {
  html: string;
  originalColors: boolean;
  foldHistory?: boolean;
  /** Zgoda na obrazy z internetu; bez niej (cytat w oknie pisania) działa samo „Pokaż obrazy”. */
  images?: MessageImages;
  onMailto?: (href: string) => void;
}) {
  const { appearance, resolvedMode: mode } = useTheme();
  const { theme, fontScale: scale } = appearance;
  const [shownHere, setShownHere] = useState(false);
  const showRemoteImages = images?.visible ?? shownHere;
  const { page, hasRemoteImages } = useMemo(() => {
    const tokens = resolveColors(mode, theme);
    const card = {
      mode,
      text: tokens["text-primary"]!,
      link: tokens["link"]!,
      border: tokens["border-primary"]!,
    };
    return messageDocument(html, {
      remoteImages: showRemoteImages,
      colors: originalColors ? null : card,
      fontSize: Math.round(FONT_SIZE * fontScale[scale]),
      foldHistory,
    });
  }, [html, showRemoteImages, originalColors, mode, theme, scale, foldHistory]);

  return (
    <div className="flex flex-col gap-4">
      {hasRemoteImages && !showRemoteImages ? (
        <div className="mr-card mr-strong flex flex-wrap items-center justify-between gap-x-3 gap-y-2 px-3 py-2 text-xs text-text-secondary">
          <span className="min-w-0 flex-1 basis-60">
            {images?.unconfirmed
              ? UNCONFIRMED_SENDER_MESSAGE
              : "Obrazy z internetu są ukryte, żeby nadawca nie wiedział, że otwierasz wiadomość."}
          </span>
          <div className="flex flex-wrap gap-2">
            <Button
              size="xs"
              variant="outline"
              icon={<ImageIcon />}
              onClick={images?.onShow ?? (() => setShownHere(true))}
            >
              Pokaż obrazy
            </Button>
            {images?.onTrust ? (
              <Button size="xs" variant="outline" disabled={images.trusting} onClick={images.onTrust}>
                Zawsze od tego nadawcy
              </Button>
            ) : null}
          </div>
        </div>
      ) : null}
      <MessageFrame page={page} paper={originalColors} mode={mode} onMailto={onMailto} />
    </div>
  );
}
