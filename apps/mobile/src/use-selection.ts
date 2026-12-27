import type { Thread } from "@aven/client/display";
import { useFocusEffect } from "@react-navigation/native";
import { useCallback, useMemo, useState } from "react";
import { BackHandler } from "react-native";
import { selectedUids, toggleThread, type SelectedThreads } from "./selection";

/** Powrót na Androidzie najpierw kończy zaznaczanie. */
function useBackToClear(active: boolean, clear: () => void) {
  useFocusEffect(
    useCallback(() => {
      if (!active) return;
      const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
        clear();
        return true;
      });
      return () => subscription.remove();
    }, [active, clear]),
  );
}

export interface ListSelection {
  threads: SelectedThreads;
  uids: ReadonlySet<number>;
  /** Trwa zaznaczanie; kończy je odznaczenie ostatniego wiersza. */
  active: boolean;
  toggle: (thread: Thread) => void;
  select: (threads: SelectedThreads) => void;
  clear: () => void;
}

export interface KeySelection {
  keys: ReadonlySet<string>;
  /** Trwa zaznaczanie; kończy je odznaczenie ostatniego wiersza. */
  active: boolean;
  toggle: (key: string) => void;
  select: (keys: readonly string[]) => void;
  clear: () => void;
}

const NOTHING: SelectedThreads = [];
const NO_KEYS: ReadonlySet<string> = new Set();

/**
 * Zaznaczanie na jednej liście. `listKey` to skrzynka i folder: numery wiadomości znaczą co innego w każdym folderze,
 * więc na innej liście nic nie jest zaznaczone. Powrót na Androidzie najpierw kończy zaznaczanie.
 */
export function useSelection(listKey: string): ListSelection {
  const [state, setState] = useState({ listKey, threads: NOTHING });
  const threads = state.listKey === listKey ? state.threads : NOTHING;
  const active = threads.length > 0;
  const uids = useMemo(() => selectedUids(threads), [threads]);

  const select = useCallback((next: SelectedThreads) => setState({ listKey, threads: next }), [listKey]);
  const clear = useCallback(() => select(NOTHING), [select]);
  const toggle = useCallback(
    (thread: Thread) =>
      setState((current) => ({
        listKey,
        threads: toggleThread(current.listKey === listKey ? current.threads : NOTHING, thread),
      })),
    [listKey],
  );

  useBackToClear(active, clear);
  return { threads, uids, active, toggle, select, clear };
}

/** Zaznaczanie wierszy o kluczach tekstowych (np. nadawców newsletterów) na jednej liście. */
export function useKeySelection(listKey: string): KeySelection {
  const [state, setState] = useState({ listKey, keys: NO_KEYS });
  const keys = state.listKey === listKey ? state.keys : NO_KEYS;
  const active = keys.size > 0;

  const select = useCallback(
    (next: readonly string[]) => setState({ listKey, keys: next.length === 0 ? NO_KEYS : new Set(next) }),
    [listKey],
  );
  const clear = useCallback(() => setState({ listKey, keys: NO_KEYS }), [listKey]);
  const toggle = useCallback(
    (key: string) =>
      setState((current) => {
        const base = current.listKey === listKey ? current.keys : NO_KEYS;
        const next = new Set(base);
        if (!next.delete(key)) next.add(key);
        return { listKey, keys: next.size === 0 ? NO_KEYS : next };
      }),
    [listKey],
  );

  useBackToClear(active, clear);
  return { keys, active, toggle, select, clear };
}
