import { messagePage } from "@aven/client/display";
import DOMPurify from "dompurify";

/**
 * HTML wiadomości do ramki bez skryptów: DOMPurify usuwa skrypty i obsługę zdarzeń, a polityka CSP w ramce
 * blokuje zewnętrzne zasoby. Obrazy z internetu (często piksele śledzące) ładują się dopiero po zgodzie.
 */
export function messageDocument(html: string, { remoteImages }: { remoteImages: boolean }): string {
  const clean = DOMPurify.sanitize(html, {
    WHOLE_DOCUMENT: false,
    FORBID_TAGS: ["script", "iframe", "object", "embed", "form", "base", "meta", "link"],
    FORBID_ATTR: ["srcset"],
  });
  return messagePage(clean, { remoteImages, target: "frame" });
}

/** Czy HTML ma obrazy z internetu (do przycisku „Pokaż obrazy”). */
export const hasRemoteImages = (html: string): boolean => /<img[^>]+src=["']?https?:/i.test(html);
