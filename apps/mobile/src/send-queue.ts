/** Wysyła wiadomość; `false`, gdy nie wyszła. */
type Send = () => Promise<boolean>;

export interface SendQueue {
  /** Wysyła po `delay` milisekundach, chyba że wcześniej ktoś ją zatrzyma. */
  add: (id: string, delay: number, send: Send) => void;
  /** Zatrzymuje czekającą wiadomość; `false`, gdy już wychodzi. */
  cancel: (id: string) => boolean;
  /** Wysyła od razu wszystko, co czeka, i czeka na wynik. `false`, gdy coś nie wyszło. */
  flush: () => Promise<boolean>;
  /** Zatrzymuje wszystko bez wysyłania, np. gdy ktoś jest już wylogowany. */
  stop: () => void;
}

/** Wiadomości po „Wyślij”: czekają kilka sekund na „Cofnij” i dopiero wtedy wychodzą. */
export function createSendQueue(): SendQueue {
  const waiting = new Map<string, { send: Send; timer: ReturnType<typeof setTimeout> }>();
  const sending = new Set<Promise<boolean>>();

  const take = (id: string): Send | undefined => {
    const entry = waiting.get(id);
    if (!entry) return undefined;
    clearTimeout(entry.timer);
    waiting.delete(id);
    return entry.send;
  };
  const start = (id: string) => {
    const task = take(id)?.();
    if (!task) return;
    sending.add(task);
    void task.finally(() => sending.delete(task));
  };

  return {
    add: (id, delay, send) => {
      waiting.set(id, { send, timer: setTimeout(() => start(id), delay) });
      if (delay === 0) start(id);
    },
    cancel: (id) => take(id) !== undefined,
    flush: async () => {
      for (const id of [...waiting.keys()]) start(id);
      return (await Promise.all(sending)).every(Boolean);
    },
    stop: () => {
      for (const id of [...waiting.keys()]) take(id);
    },
  };
}
