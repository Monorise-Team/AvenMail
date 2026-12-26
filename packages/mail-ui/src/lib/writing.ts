"use client";

import type { MessageRef } from "@aven/contracts";
import { useEffect, useRef, useState } from "react";
import type { ReplyOrigin, ReturnedMessage } from "./outbox.js";

/** Otwarta w czytniku wiadomość razem z resztą rozmowy z tego samego folderu. */
export interface Reading {
  accountId: string;
  folder: string;
  uids: readonly number[];
}

/** Pisana wiadomość; `problem` i `unsaved`, gdy wróciła po „Cofnij” albo nieudanym wysłaniu. */
export interface Writing extends Pick<ReturnedMessage, "accountId" | "draft" | "problem" | "source" | "origin"> {
  id: number;
  unsaved?: boolean;
  /** Ma własne okno, także gdy otwarta jest wiadomość, na którą odpowiada. */
  detached: boolean;
}

/** Pod otwartą wiadomością, w rozwiniętym oknie w rogu albo zwinięta do paska. */
export type WritingPlacement = "inline" | "window" | "bar";

/** To, o co lista pisanych wiadomości pyta pojedyncze okno. */
export interface WritingHandle {
  focus: () => void;
  /** Ktoś coś zmienił albo treść leży już w wersjach roboczych. */
  isTouched: () => boolean;
  saved: () => MessageRef | undefined;
  /** Zapisuje zmiany w wersjach roboczych; `false`, gdy się nie udało. */
  save: () => Promise<boolean>;
}

let writingCount = 0;
/** Każda wiadomość dostaje nowe okno pisania, także gdy otwiera się w chwili zamknięcia poprzedniej. */
function nextWritingId(): number {
  writingCount += 1;
  return writingCount;
}

const isBeside = ({ accountId, origin }: Pick<Writing, "accountId" | "origin">, reading: Reading | null): boolean =>
  Boolean(
    origin?.opened &&
    reading &&
    accountId === reading.accountId &&
    origin.opened.folder === reading.folder &&
    reading.uids.includes(origin.opened.uid),
  );

const sameRef = (a: MessageRef | undefined, b: MessageRef | undefined): boolean =>
  Boolean(a && b && a.folder === b.folder && a.uid === b.uid);

const sameReply = (a: ReplyOrigin | undefined, b: ReplyOrigin | undefined): boolean =>
  Boolean(a && b && a.kind === b.kind && sameRef(a, b));

/**
 * Wszystkie pisane wiadomości. Odpowiedź stoi pod otwartą wiadomością i zwija się do paska, gdy otwiera się inną;
 * po powrocie znów jest na miejscu. Pozostałe mają okno w rogu, a rozwinięte jest najwyżej jedno.
 */
export function useWriting(reading: Reading | null) {
  const [items, setItems] = useState<readonly Writing[]>([]);
  const [expandedId, setExpandedId] = useState<number | null>(null);
  const handles = useRef(new Map<number, WritingHandle>());
  // „Cofnij” z komunikatu wraca po kilku sekundach, a liczy się to, co jest otwarte wtedy
  const latest = useRef({ items, reading });
  useEffect(() => {
    latest.current = { items, reading };
  }, [items, reading]);

  const inlineId = items.find((item) => !item.detached && isBeside(item, reading))?.id ?? null;

  const change = (id: number, changes: Partial<Writing>) =>
    setItems((current) => current.map((item) => (item.id === id ? { ...item, ...changes } : item)));

  /** Rozwija wiadomość w oknie, także tę spod otwartej wiadomości. */
  const expand = (id: number) => {
    change(id, { detached: true });
    setExpandedId(id);
  };

  const open = (message: Omit<Writing, "id" | "detached">) => {
    const id = nextWritingId();
    const now = latest.current;
    const beside = isBeside(message, now.reading);
    // Otwarte i niezmienione okno niczego nie traci, więc ustępuje miejsca następnemu
    const untouched = new Set(
      now.items.filter((item) => handles.current.get(item.id)?.isTouched() === false).map((item) => item.id),
    );
    setItems((current) => [
      ...current
        .filter((item) => !untouched.has(item.id))
        .map((item) => (beside && isBeside(item, now.reading) ? { ...item, detached: true } : item)),
      { ...message, id, detached: !beside },
    ]);
    setExpandedId(beside ? null : id);
  };

  return {
    items,
    placementOf: (id: number, inlineReady: boolean): WritingPlacement => {
      if (id === inlineId && inlineReady) return "inline";
      return id === expandedId ? "window" : "bar";
    },
    expandedId,
    open,
    expand,
    collapse: () => setExpandedId(null),
    changeSender: (id: number, accountId: string) => change(id, { accountId }),
    close: (id: number) => {
      setItems((current) => current.filter((item) => item.id !== id));
      setExpandedId((current) => (current === id ? null : current));
    },
    /** Pokazuje już zaczętą odpowiedź tego samego rodzaju; `false`, gdy jej nie ma. */
    resumeReply: (accountId: string, origin: ReplyOrigin): boolean => {
      const existing = items.find((item) => item.accountId === accountId && sameReply(item.origin, origin));
      if (!existing) return false;
      if (existing.id === inlineId) handles.current.get(existing.id)?.focus();
      else expand(existing.id);
      return true;
    },
    /** Jak wyżej, dla wersji roboczej, która jest już otwarta. */
    resumeDraft: (accountId: string, ref: MessageRef): boolean => {
      const existing = items.find(
        (item) => item.accountId === accountId && sameRef(handles.current.get(item.id)?.saved(), ref),
      );
      if (existing) expand(existing.id);
      return existing !== undefined;
    },
    register: (id: number, handle: WritingHandle | null) => {
      if (handle) handles.current.set(id, handle);
      else handles.current.delete(id);
    },
    /** Zapisuje wszystkie zaczęte wiadomości, np. przed wylogowaniem; rozwija pierwszą, której się nie udało. */
    saveAll: async (): Promise<boolean> => {
      const results = await Promise.all(
        [...handles.current].map(async ([id, handle]) => ({ id, saved: !handle.isTouched() || (await handle.save()) })),
      );
      const failed = results.find(({ saved }) => !saved);
      if (failed) expand(failed.id);
      return !failed;
    },
  };
}
