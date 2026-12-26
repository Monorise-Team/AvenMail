import { searchCountLabel } from "@aven/client/display";
import type { DragEvent } from "react";

/** Własny typ, więc upuszczenie w innym programie nic nie wklei, a folder nie przyjmie tekstu ani plików. */
const MESSAGES_TYPE = "application/x-avenmail-messages";

export interface DraggedMessages {
  folder: string;
  uids: number[];
}

/** Zaczyna przeciąganie wiadomości na folder; pod kursorem jest dymek z ich liczbą. */
export function startMessageDrag(event: DragEvent, dragged: DraggedMessages): void {
  event.dataTransfer.setData(MESSAGES_TYPE, JSON.stringify(dragged));
  event.dataTransfer.effectAllowed = "move";
  const label = document.createElement("div");
  label.textContent = searchCountLabel(dragged.uids.length);
  label.className = "mr-float fixed -top-40 left-0 rounded-full px-3 py-1.5 text-sm font-medium text-text-primary";
  document.body.append(label);
  event.dataTransfer.setDragImage(label, -12, 0);
  // Przeglądarka robi zdjęcie dymku zaraz po tym zdarzeniu, więc potem jest już zbędny
  setTimeout(() => label.remove());
}

export const carriesMessages = (event: DragEvent): boolean => event.dataTransfer.types.includes(MESSAGES_TYPE);

export function droppedMessages(event: DragEvent): DraggedMessages | null {
  const data = event.dataTransfer.getData(MESSAGES_TYPE);
  return data ? (JSON.parse(data) as DraggedMessages) : null;
}
