import type { Thread } from "@aven/client/display";
import { useFocusEffect } from "@react-navigation/native";
import { useCallback, useMemo, useState } from "react";
import { BackHandler } from "react-native";
import { selectedUids, toggleThread, type SelectedThreads } from "./selection";

export interface ListSelection {
  threads: SelectedThreads;
  uids: ReadonlySet<number>;
  /** Trwa zaznaczanie; kończy je odznaczenie ostatniego wiersza. */
  active: boolean;
  toggle: (thread: Thread) => void;
  select: (threads: SelectedThreads) => void;
  clear: () => void;
}

const NOTHING: SelectedThreads = [];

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
  return { threads, uids, active, toggle, select, clear };
}
