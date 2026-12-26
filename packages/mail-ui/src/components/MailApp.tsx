"use client";

import { ApiError, type AvenClient } from "@aven/client";
import {
  canManageMailboxes,
  canReadMail,
  canSendMail,
  draftFromMessage,
  emptyDraft,
  errorMessage,
  folderLabel,
  forwardDraft,
  normalizeSearch,
  replyDraft,
  resolveAccessDenialMessage,
  type Draft,
} from "@aven/client/display";
import type { MailAccount, Me, Message, MessageRef, MessageSummary } from "@aven/contracts";
import { AppShell, Button, Card, EmptyState, TitleBar, TooltipProvider } from "@monorise-team/ui";
import {
  QueryClient,
  QueryClientProvider,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { Inbox, Plus, RefreshCw, ShieldAlert } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { readAccountParam } from "../lib/access.js";
import { useAccounts } from "../lib/accounts.js";
import { MailContext, useMailClient, type MailContextValue, type Platform } from "../lib/context.js";
import { downloadInBrowser } from "../lib/files.js";
import { openHash, parseView, useHash, VIEW_HASHES } from "../lib/views.js";
import { AccountDialog } from "./AccountDialog.js";
import { useSettingsHotkeys } from "./AppSidebar.js";
import { Composer } from "./Composer.js";
import { MailSidebar } from "./MailSidebar.js";
import { MessageList } from "./MessageList.js";
import { Reader } from "./Reader.js";
import { MailboxSettings, SettingsView } from "./SettingsView.js";
import { LoadErrorView, LoadingView, NoAccessView, SignIn, SupportEndedView } from "./SignIn.js";
import { SupportView } from "./SupportView.js";

const PAGE_SIZE = 50;

/** Jak często AvenMail sprawdza, czy zgoda na dostęp serwisowy jeszcze trwa (ADR-0119). */
const SUPPORT_CHECK_MS = 60_000;

const isSignedOut = (error: unknown): boolean => error instanceof ApiError && error.status === 401;

export interface MailAppProps {
  client: AvenClient;
  platform: Platform;
  /** Logowanie kontem Monorise w aplikacji na komputer (zob. MailContextValue.signIn). */
  signIn?: (cancelled: AbortSignal) => Promise<string | null>;
  /** Wylogowanie w aplikacji na komputer (zob. MailContextValue.signOut). */
  signOut?: () => Promise<void>;
  /** Zapis pliku w aplikacji na komputer (zob. MailContextValue.saveFile); domyślnie robi to przeglądarka. */
  saveFile?: MailContextValue["saveFile"];
}

/** Cała poczta: logowanie, skrzynki, foldery, lista, czytanie i pisanie. Wspólna dla przeglądarki i komputera. */
export function MailApp({ client, platform, signIn, signOut, saveFile = downloadInBrowser }: MailAppProps) {
  const [queryClient] = useState(
    () => new QueryClient({ defaultOptions: { queries: { staleTime: 30_000, retry: 1, refetchOnWindowFocus: true } } }),
  );
  const context = useMemo(
    () => ({ client, platform, signIn, signOut, saveFile }),
    [client, platform, signIn, signOut, saveFile],
  );
  return (
    <MailContext value={context}>
      <QueryClientProvider client={queryClient}>
        <TooltipProvider>
          <Session />
        </TooltipProvider>
      </QueryClientProvider>
    </MailContext>
  );
}

function Session() {
  const { client, signOut } = useMailClient();
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);
  // W trybie wsparcia sprawdzamy sesję co minutę i po powrocie do okna, żeby po końcu zgody dane firmy zniknęły
  // z ekranu także bez kliknięcia.
  const me = useQuery({
    queryKey: ["me"],
    queryFn: () => client.session.me(),
    retry: false,
    refetchInterval: ({ state }) => (state.data?.support && !isSignedOut(state.error) ? SUPPORT_CHECK_MS : false),
    refetchOnWindowFocus: ({ state }) => (state.data?.support ? "always" : true),
  });

  const handleSignOut = useCallback(async () => {
    setBusy(true);
    try {
      if (signOut) await signOut();
      else await client.session.signOut().catch(() => null);
      // Ostatni profil zostaje do odpowiedzi serwera: po nim widać, czy skończyła się sesja osoby, czy operatora
      queryClient.removeQueries({ predicate: ({ queryKey }) => queryKey[0] !== "me" });
      await me.refetch();
    } finally {
      setBusy(false);
    }
  }, [client, me, queryClient, signOut]);

  if (me.isPending) {
    return <LoadingView />;
  }
  if (isSignedOut(me.error)) {
    if (me.data?.support) return <SupportEndedView />;
    return (
      <SignIn
        onSignedIn={() => {
          void queryClient.invalidateQueries();
        }}
      />
    );
  }
  // Chwilowa awaria przy odświeżaniu profilu nie zamyka otwartej poczty ani pisanej wiadomości
  if (!me.data) {
    return <LoadErrorView error={errorMessage(me.error)} onRetry={() => void me.refetch()} />;
  }

  if (me.data.support) {
    return <SupportView me={me.data} support={me.data.support} busy={busy} onSignOut={() => void handleSignOut()} />;
  }

  const accessDenialMessage = resolveAccessDenialMessage(me.data.capabilities);
  if (accessDenialMessage) {
    return (
      <NoAccessView
        me={me.data}
        message={accessDenialMessage}
        busy={busy || me.isFetching}
        onRetry={() => void me.refetch()}
        onSignOut={() => void handleSignOut()}
      />
    );
  }

  return <Mailbox me={me.data} busy={busy} onSignOut={() => void handleSignOut()} />;
}

interface Selection {
  folder: string;
  uid: number | null;
}

const INBOX: Selection = { folder: "INBOX", uid: null };

function Mailbox({ me, busy, onSignOut }: { me: Me; busy: boolean; onSignOut: () => void }) {
  const { client, platform } = useMailClient();
  const queryClient = useQueryClient();
  const hash = useHash();
  const view = parseView(hash);
  const userName = me.employee.fullName || me.account.email || "Konto Monorise";
  const allowRead = canReadMail(me.capabilities);
  const allowSend = canSendMail(me.capabilities);
  const allowManageMailboxes = canManageMailboxes(me.capabilities);

  const accounts = useAccounts();
  const [accountId, setAccountId] = useState<string | null>(() =>
    typeof window === "undefined" ? null : readAccountParam(window.location.search),
  );
  const [selection, setSelection] = useState<Selection>(INBOX);
  const [searchInput, setSearchInput] = useState("");
  const [activeSearch, setActiveSearch] = useState<string | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const [accountDialog, setAccountDialog] = useState(false);
  const [draft, setDraft] = useState<Draft | null>(null);

  const clearSearch = useCallback(() => {
    setSearchInput("");
    setActiveSearch(null);
  }, []);

  const account: MailAccount | undefined = accounts.data?.find((a) => a.id === accountId) ?? accounts.data?.[0];
  const activeId = account?.id ?? null;

  const folders = useQuery({
    queryKey: ["folders", activeId],
    queryFn: () => client.mail.folders(activeId!),
    enabled: Boolean(activeId && allowRead),
  });

  const messages = useInfiniteQuery({
    queryKey: ["messages", activeId, selection.folder],
    queryFn: ({ pageParam }) => client.mail.messages(activeId!, selection.folder, pageParam, PAGE_SIZE),
    initialPageParam: 1,
    getNextPageParam: (last) => (last.page * last.pageSize < last.total ? last.page + 1 : undefined),
    enabled: Boolean(activeId && allowRead && !activeSearch),
  });
  const search = useInfiniteQuery({
    queryKey: ["messages", activeId, selection.folder, "search", activeSearch],
    queryFn: ({ pageParam }) => client.mail.search(activeId!, selection.folder, activeSearch!, pageParam, PAGE_SIZE),
    initialPageParam: 1,
    getNextPageParam: (last) => (last.page * last.pageSize < last.total ? last.page + 1 : undefined),
    enabled: Boolean(activeId && allowRead && activeSearch),
  });
  const { refetch: refetchSearch } = search;
  const activeFeed = activeSearch ? search : messages;
  const currentFolder = folders.data?.find((folder) => folder.path === selection.folder);
  const folderName = currentFolder ? folderLabel(currentFolder) : selection.folder;
  const list: MessageSummary[] = useMemo(
    () => activeFeed.data?.pages.flatMap((page) => page.messages) ?? [],
    [activeFeed.data],
  );

  const submitSearch = useCallback(() => {
    const normalized = normalizeSearch(searchInput);
    if (!normalized) return;
    if (normalized === activeSearch) void refetchSearch();
    else setActiveSearch(normalized);
  }, [activeSearch, refetchSearch, searchInput]);

  const message = useQuery({
    queryKey: ["message", activeId, selection.folder, selection.uid],
    queryFn: () => client.mail.message(activeId!, selection.folder, selection.uid!),
    enabled: Boolean(activeId && selection.uid && allowRead),
    staleTime: 5 * 60_000,
    retry: (count, error) => !(error instanceof ApiError && error.code === "NOT_FOUND") && count < 1,
  });

  // Otwarta wersja robocza mogła zostać zastąpiona nowszym UID: wracamy do listy bez komunikatu błędu
  const messageNotFound = message.error instanceof ApiError && message.error.code === "NOT_FOUND";
  const openUid = messageNotFound ? null : selection.uid;

  const refreshLists = useCallback(async () => {
    await queryClient.invalidateQueries({ queryKey: ["folders", activeId] });
    await queryClient.invalidateQueries({ queryKey: ["messages", activeId] });
  }, [activeId, queryClient]);

  const setFlags = useMutation({
    mutationFn: (flags: { uid: number; seen?: boolean; flagged?: boolean }) =>
      client.mail.setFlags(activeId!, selection.folder, flags.uid, { seen: flags.seen, flagged: flags.flagged }),
    // Otwarta wiadomość żyje osobno od listy, więc bez tego gwiazdka przy niej zostałaby stara
    onSuccess: (_, { uid, ...flags }) =>
      queryClient.setQueryData<Message>(["message", activeId, selection.folder, uid], (current) =>
        current ? { ...current, ...flags } : current,
      ),
    onSettled: refreshLists,
  });
  const remove = useMutation({
    mutationFn: (uid: number) => client.mail.remove(activeId!, selection.folder, uid),
    onSuccess: async () => {
      setSelection((current) => ({ ...current, uid: null }));
      await refreshLists();
    },
  });

  // Otwarta wiadomość staje się przeczytana
  const opened = openUid ? message.data : undefined;
  useEffect(() => {
    if (opened && !opened.seen && !setFlags.isPending) setFlags.mutate({ uid: opened.uid, seen: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- tylko przy otwarciu nowej wiadomości
  }, [opened?.uid]);

  const reply = useCallback(
    (all: boolean) => {
      if (!allowSend || !opened || opened.draft || !account) return;
      setDraft(replyDraft(opened, account, all));
    },
    [account, allowSend, opened],
  );

  const forward = useCallback(() => {
    if (!allowSend || !opened || opened.draft) return;
    setDraft(forwardDraft(opened, selection.folder));
  }, [allowSend, opened, selection.folder]);

  const continueDraft = useCallback(() => {
    if (!allowSend || !opened?.draft) return;
    setDraft(draftFromMessage(opened, selection.folder));
  }, [allowSend, opened, selection.folder]);

  const handleDraftRemoved = useCallback(
    (ref: MessageRef) => {
      queryClient.removeQueries({ queryKey: ["message", activeId, ref.folder, ref.uid] });
      setSelection((current) =>
        current.folder === ref.folder && current.uid === ref.uid ? { ...current, uid: null } : current,
      );
    },
    [activeId, queryClient],
  );

  const openAccount = useCallback(
    (id: string) => {
      setAccountId(id);
      setSelection(INBOX);
      clearSearch();
    },
    [clearSearch],
  );

  const closeMessage = useCallback(() => setSelection((current) => ({ ...current, uid: null })), []);

  useSettingsHotkeys();

  // Skróty klawiszowe jak w desktopowym Aven; w „Ustawieniach” nie zmieniają niewidocznej poczty
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null;
      // Escape, który właśnie zamknął okno, np. podgląd pliku, nie zamyka też wiadomości pod nim
      if (event.defaultPrevented) return;
      if (event.metaKey || event.ctrlKey || event.altKey || draft || accountDialog || view !== "mail") return;
      if (target && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))) return;
      const index = list.findIndex((m) => m.uid === selection.uid);
      const go = (next: number) => {
        const item = list[Math.max(0, Math.min(list.length - 1, next))];
        if (item) setSelection((current) => ({ ...current, uid: item.uid }));
      };
      switch (event.key) {
        case "j":
          if (allowRead) go(index + 1);
          else return;
          break;
        case "k":
          if (allowRead) go(index - 1);
          else return;
          break;
        case "c":
          if (allowSend) setDraft(emptyDraft);
          else return;
          break;
        case "r":
          if (allowSend) reply(false);
          else return;
          break;
        case "a":
          if (allowSend) reply(true);
          else return;
          break;
        case "f":
          if (allowSend) forward();
          else return;
          break;
        case "s":
          if (allowRead && opened) setFlags.mutate({ uid: opened.uid, flagged: !opened.flagged });
          else return;
          break;
        case "u":
          if (allowRead && opened) setFlags.mutate({ uid: opened.uid, seen: false });
          else return;
          break;
        case "#":
        case "Delete":
          if (allowRead && openUid) remove.mutate(openUid);
          else return;
          break;
        case "/":
          if (allowRead && activeId) {
            searchRef.current?.focus();
            searchRef.current?.select();
          } else return;
          break;
        case "Escape":
          closeMessage();
          break;
        default:
          return;
      }
      event.preventDefault();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [
    accountDialog,
    activeId,
    allowRead,
    allowSend,
    closeMessage,
    draft,
    forward,
    list,
    openUid,
    opened,
    remove,
    reply,
    selection.uid,
    setFlags,
    view,
  ]);

  const titleBar =
    platform === "desktop" ? (
      <TitleBar insetStart={84} className="justify-center">
        <span className="uppercase">AvenMail</span>
        {account ? (
          <>
            <span aria-hidden>·</span>
            <span className="text-accent">{account.email}</span>
          </>
        ) : null}
      </TitleBar>
    ) : undefined;

  let content: ReactNode;
  if (view === "settings") {
    content = (
      <SettingsView
        hash={hash}
        mailboxes={
          <MailboxSettings
            userName={userName}
            canManage={allowManageMailboxes}
            onAdd={() => setAccountDialog(true)}
            onRemoved={(id) => {
              if (id !== activeId) return;
              setAccountId(null);
              setSelection(INBOX);
              clearSearch();
            }}
          />
        }
      />
    );
  } else if (accounts.isPending) {
    content = (
      <>
        <Card surface="middle" className="w-96" />
        <Card surface="reading" className="flex-1" />
      </>
    );
  } else if (accounts.error) {
    content = (
      <Card surface="reading" className="flex flex-1 items-center justify-center">
        <EmptyState
          icon={<ShieldAlert />}
          title="Nie udało się pobrać skrzynek"
          description={errorMessage(accounts.error)}
          action={
            <Button variant="primary" icon={<RefreshCw />} onClick={() => void accounts.refetch()}>
              Spróbuj ponownie
            </Button>
          }
        />
      </Card>
    );
  } else if (!account) {
    content = (
      <Card surface="reading" className="flex flex-1 items-center justify-center">
        <EmptyState
          icon={<Inbox />}
          title={`Witaj, ${userName}`}
          description={
            allowManageMailboxes
              ? "Dodaj pierwszą skrzynkę: wystarczy adres i hasło. Serwery podpowiemy dla znanych dostawców."
              : "Nie masz jeszcze podłączonej skrzynki pocztowej. Poproś administratora firmy o uprawnienie zarządzania skrzynkami."
          }
          action={
            allowManageMailboxes ? (
              <Button variant="primary" size="lg" icon={<Plus />} onClick={() => setAccountDialog(true)}>
                Dodaj skrzynkę
              </Button>
            ) : null
          }
        />
      </Card>
    );
  } else {
    content = (
      <>
        <MessageList
          folderName={folderName}
          folderRole={currentFolder?.role ?? null}
          allowRead={allowRead}
          activeSearch={activeSearch}
          searchInput={searchInput}
          searchRef={searchRef}
          hidden={openUid !== null}
          selectedUid={openUid}
          messages={list}
          total={activeFeed.data?.pages[0]?.total}
          isPending={activeFeed.isPending}
          isFetching={activeFeed.isFetching}
          error={activeFeed.error}
          hasNextPage={activeFeed.hasNextPage}
          isFetchingNextPage={activeFeed.isFetchingNextPage}
          onSearchInputChange={setSearchInput}
          onSearchSubmit={submitSearch}
          onSearchClear={clearSearch}
          onSelect={(uid) => setSelection((current) => ({ ...current, uid }))}
          onRefresh={() => void refreshLists()}
          onLoadMore={() => void activeFeed.fetchNextPage()}
        />

        <Reader
          open={openUid !== null}
          accountId={activeId ?? ""}
          folder={selection.folder}
          message={openUid ? message.data : undefined}
          loading={Boolean(openUid) && message.isPending}
          error={message.error && !messageNotFound ? errorMessage(message.error) : null}
          actions={{
            onBack: closeMessage,
            onContinueDraft: allowSend ? continueDraft : undefined,
            onReply: () => reply(false),
            onReplyAll: () => reply(true),
            onForward: forward,
            onToggleFlag: () => opened && setFlags.mutate({ uid: opened.uid, flagged: !opened.flagged }),
            onMarkUnread: () => opened && setFlags.mutate({ uid: opened.uid, seen: false }),
            onDelete: () => openUid && remove.mutate(openUid),
          }}
        />
      </>
    );
  }

  return (
    <AppShell titleBar={titleBar}>
      <MailSidebar
        me={me}
        view={view}
        busy={busy}
        accounts={accounts.data ?? []}
        account={account}
        folders={folders}
        folder={selection.folder}
        allowRead={allowRead}
        allowManageMailboxes={allowManageMailboxes}
        onOpenAccount={(id) => {
          openAccount(id);
          openHash(VIEW_HASHES.mail);
        }}
        onOpenFolder={(folder) => {
          setSelection({ folder, uid: null });
          clearSearch();
          openHash(VIEW_HASHES.mail);
        }}
        onAddAccount={() => setAccountDialog(true)}
        onCompose={allowSend ? () => setDraft(emptyDraft) : undefined}
        onSignOut={onSignOut}
      />
      {content}
      {allowManageMailboxes ? (
        <AccountDialog open={accountDialog} onOpenChange={setAccountDialog} onCreated={openAccount} />
      ) : null}
      {account && draft && allowSend ? (
        <Composer
          accountId={account.id}
          from={account.displayName ? `${account.displayName} <${account.email}>` : account.email}
          draft={draft}
          onClose={() => setDraft(null)}
          onDraftRemoved={handleDraftRemoved}
        />
      ) : null}
    </AppShell>
  );
}
