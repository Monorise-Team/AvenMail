"use client";

import {
  CONTACT_ALL_MESSAGES_LABEL,
  CONTACT_ATTACHMENTS_TITLE,
  CONTACT_CARD_TITLE,
  CONTACT_COPIED_LABEL,
  CONTACT_COPY_ADDRESS_LABEL,
  CONTACT_EMPTY_MESSAGE,
  CONTACT_EMPTY_SUBJECT,
  CONTACT_LOAD_ERROR,
  CONTACT_LOADING_LABEL,
  CONTACT_RECENT_TITLE,
  CONTACT_RETRY_LABEL,
  CONTACT_SAME_COMPANY_TITLE,
  CONTACT_WRITE_LABEL,
  contactFromQuery,
  contactSearches,
  displayName,
  folderLabel,
  listDate,
  mergeContactMessages,
  sameCompany,
} from "@aven/client/display";
import type { Address, Folder } from "@aven/contracts";
import { Avatar, Button, Dialog, Skeleton, useToast } from "@monorise-team/ui";
import { useQueries, useQuery } from "@tanstack/react-query";
import { Copy, Paperclip, PenSquare, RefreshCw, Search } from "lucide-react";
import { createContext, use, useCallback, useMemo, useState, type ReactNode } from "react";
import { COPY_FAILED, copyText } from "../lib/clipboard.js";
import { useMailClient } from "../lib/context.js";

export interface ContactCardContextValue {
  openContact: (address: Address, folder: string) => void;
}

const ContactCardContext = createContext<ContactCardContextValue | null>(null);

/** Zwraca akcję otwarcia karty kontaktu albo `null` poza `ContactCardProvider`. */
export function useContactCard(): ContactCardContextValue | null {
  return use(ContactCardContext);
}

export interface ContactCardProviderProps {
  accountId: string;
  ownAddress: string;
  folders: readonly Folder[];
  children: ReactNode;
  /** Brak, gdy rola nie pozwala wysyłać wiadomości. */
  onCompose?: (to: Address) => void;
  /** Brak w osobnym oknie wiadomości, bo nie ma w nim listy. */
  onSearch?: (address: string) => void;
  onOpenMessage: (folder: string, uid: number) => void;
}

interface ContactTarget {
  accountId: string;
  address: Address;
  folder: string;
}

/** Udostępnia kartę kontaktu otwieraną z nadawcy lub odbiorców wiadomości w przeglądarce i na komputerze. */
export function ContactCardProvider({
  accountId,
  ownAddress,
  folders,
  children,
  onCompose,
  onSearch,
  onOpenMessage,
}: ContactCardProviderProps) {
  const [target, setTarget] = useState<ContactTarget | null>(null);

  const openContact = useCallback(
    (address: Address, folder: string) => {
      setTarget({ accountId, address, folder });
    },
    [accountId],
  );

  const close = useCallback(() => setTarget(null), []);
  const value = useMemo<ContactCardContextValue>(() => ({ openContact }), [openContact]);
  const active = target && target.accountId === accountId ? target : null;

  return (
    <ContactCardContext value={value}>
      {children}
      {active ? (
        <ContactCardDialog
          accountId={accountId}
          ownAddress={ownAddress}
          folders={folders}
          address={active.address}
          folder={active.folder}
          onClose={close}
          onSelectContact={(address) => setTarget({ accountId, address, folder: active.folder })}
          onCompose={onCompose}
          onSearch={onSearch}
          onOpenMessage={onOpenMessage}
        />
      ) : null}
    </ContactCardContext>
  );
}

function ContactCardDialog({
  accountId,
  ownAddress,
  folders,
  address,
  folder,
  onClose,
  onSelectContact,
  onCompose,
  onSearch,
  onOpenMessage,
}: {
  accountId: string;
  ownAddress: string;
  folders: readonly Folder[];
  address: Address;
  folder: string;
  onClose: () => void;
  onSelectContact: (address: Address) => void;
  onCompose?: (to: Address) => void;
  onSearch?: (address: string) => void;
  onOpenMessage: (folder: string, uid: number) => void;
}) {
  const { client } = useMailClient();
  const { toast } = useToast();

  const searches = useMemo(() => contactSearches(address.address, folders, folder), [address.address, folders, folder]);

  const results = useQueries({
    queries: searches.map((item) => ({
      queryKey: ["contact-search", accountId, item.folder, item.query] as const,
      queryFn: () => client.mail.search(accountId, item.folder, item.query, 1, 10),
      staleTime: 60_000,
      retry: false,
      refetchOnWindowFocus: false,
    })),
  });

  // Te same opcje co w Composer.tsx, żeby współdzielić pamięć podręczną listy kontaktów
  const { data: contacts = [] } = useQuery({
    queryKey: ["contacts", accountId],
    queryFn: () => client.mail.contacts(accountId),
    staleTime: 10 * 60_000,
    retry: false,
    refetchOnWindowFocus: false,
  });

  const recentMessages = mergeContactMessages(
    searches.flatMap((item, index) => {
      const data = results[index]?.data;
      return item.kind === "messages" && data ? [{ folder: item.folder, messages: data.messages }] : [];
    }),
  );
  const fileMessages = mergeContactMessages(
    searches.flatMap((item, index) => {
      const data = results[index]?.data;
      return item.kind === "files" && data ? [{ folder: item.folder, messages: data.messages }] : [];
    }),
  );
  const colleagues = sameCompany(contacts, address.address, ownAddress);

  const anyPending = results.some((result) => result.isPending);
  const anyError = results.some((result) => result.isError);
  const showSkeleton = anyPending && recentMessages.length === 0 && fileMessages.length === 0;
  const showEmpty =
    !anyPending && !anyError && recentMessages.length === 0 && fileMessages.length === 0 && colleagues.length === 0;
  const canSearch = contactFromQuery(address.address) !== null;
  const name = displayName(address);

  const folderNameOf = (path: string): string | null => {
    if (path === folder) return null;
    const match = folders.find((item) => item.path === path);
    return match ? folderLabel(match) : path;
  };

  async function copyAddress() {
    toast((await copyText(address.address)) ? { tone: "success", title: CONTACT_COPIED_LABEL } : COPY_FAILED);
  }

  function retryFailed() {
    for (const result of results) {
      if (result.isError) void result.refetch();
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      title={CONTACT_CARD_TITLE}
      className="max-w-md"
    >
      <div className="flex flex-col gap-4">
        <div className="flex items-center gap-3">
          <Avatar name={name} seed={address.address} size="lg" />
          <div className="min-w-0 flex-1">
            <p className="truncate text-base font-semibold text-text-primary">{name}</p>
            {address.name && address.name !== address.address ? (
              <p className="truncate text-sm text-text-secondary select-text">{address.address}</p>
            ) : (
              <p className="truncate text-xs text-text-tertiary select-text">{address.address}</p>
            )}
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          {onCompose ? (
            <Button
              variant="primary"
              size="sm"
              icon={<PenSquare aria-hidden />}
              onClick={() => {
                onClose();
                onCompose(address);
              }}
            >
              {CONTACT_WRITE_LABEL}
            </Button>
          ) : null}
          <Button variant="secondary" size="sm" icon={<Copy aria-hidden />} onClick={() => void copyAddress()}>
            {CONTACT_COPY_ADDRESS_LABEL}
          </Button>
          {onSearch ? (
            <Button
              variant="secondary"
              size="sm"
              icon={<Search aria-hidden />}
              disabled={!canSearch}
              onClick={() => {
                onClose();
                onSearch(address.address);
              }}
            >
              {CONTACT_ALL_MESSAGES_LABEL}
            </Button>
          ) : null}
        </div>

        <div className="flex max-h-[60vh] flex-col gap-4 overflow-y-auto pr-1">
          {showSkeleton ? (
            <div className="flex min-h-40 flex-col gap-2" aria-busy="true" aria-label={CONTACT_LOADING_LABEL}>
              <Skeleton className="h-9 w-full" />
              <Skeleton className="h-9 w-full" />
              <Skeleton className="h-9 w-5/6" />
              <Skeleton className="h-9 w-4/5" />
            </div>
          ) : null}

          {recentMessages.length > 0 ? (
            <section className="flex flex-col gap-1">
              <h3 className="px-2 text-xs font-semibold text-text-tertiary">{CONTACT_RECENT_TITLE}</h3>
              <ul className="flex flex-col">
                {recentMessages.map((item) => {
                  const badge = folderNameOf(item.folder);
                  return (
                    <li key={`${item.folder}\0${item.uid}`}>
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onOpenMessage(item.folder, item.uid);
                        }}
                        className="flex w-full items-center gap-2 rounded-row px-2 py-2 text-left text-sm transition-colors outline-none hover:bg-bg-hover focus-visible:ring-2 focus-visible:ring-accent"
                      >
                        <span className="min-w-0 flex-1 truncate text-text-primary">
                          {item.subject || CONTACT_EMPTY_SUBJECT}
                        </span>
                        {badge ? (
                          <span className="shrink-0 rounded-row bg-bg-hover px-1.5 py-0.5 text-[11px] font-medium text-text-secondary">
                            {badge}
                          </span>
                        ) : null}
                        <time className="shrink-0 text-xs text-text-tertiary tabular-nums" dateTime={item.date}>
                          {listDate(item.date)}
                        </time>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          ) : null}

          {fileMessages.length > 0 ? (
            <section className="flex flex-col gap-1">
              <h3 className="px-2 text-xs font-semibold text-text-tertiary">{CONTACT_ATTACHMENTS_TITLE}</h3>
              <ul className="flex flex-col">
                {fileMessages.map((item) => (
                  <li key={`${item.folder}\0${item.uid}`}>
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenMessage(item.folder, item.uid);
                      }}
                      className="flex w-full items-center gap-2 rounded-row px-2 py-2 text-left text-sm transition-colors outline-none hover:bg-bg-hover focus-visible:ring-2 focus-visible:ring-accent"
                    >
                      <Paperclip className="size-3.5 shrink-0 text-text-tertiary" aria-hidden />
                      <span className="min-w-0 flex-1 truncate text-text-primary">
                        {item.subject || CONTACT_EMPTY_SUBJECT}
                      </span>
                      <time className="shrink-0 text-xs text-text-tertiary tabular-nums" dateTime={item.date}>
                        {listDate(item.date)}
                      </time>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          {colleagues.length > 0 ? (
            <section className="flex flex-col gap-1">
              <h3 className="px-2 text-xs font-semibold text-text-tertiary">{CONTACT_SAME_COMPANY_TITLE}</h3>
              <ul className="flex flex-col">
                {colleagues.map((person) => {
                  const personName = displayName(person);
                  return (
                    <li key={person.address.toLowerCase()}>
                      <button
                        type="button"
                        onClick={() => onSelectContact(person)}
                        className="flex w-full items-center gap-2.5 rounded-row px-2 py-1.5 text-left text-sm transition-colors outline-none hover:bg-bg-hover focus-visible:ring-2 focus-visible:ring-accent"
                      >
                        <Avatar name={personName} seed={person.address} size="sm" />
                        <span className="flex min-w-0 flex-1 flex-col">
                          <span className="truncate font-medium text-text-primary">{personName}</span>
                          {person.name && person.name !== person.address ? (
                            <span className="truncate text-xs text-text-tertiary">{person.address}</span>
                          ) : null}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          ) : null}

          {anyError ? (
            <div className="flex flex-wrap items-center justify-between gap-2 px-2 text-xs text-text-secondary">
              <span>{CONTACT_LOAD_ERROR}</span>
              <Button variant="ghost" size="xs" icon={<RefreshCw aria-hidden />} onClick={retryFailed}>
                {CONTACT_RETRY_LABEL}
              </Button>
            </div>
          ) : null}

          {showEmpty ? <p className="px-2 py-4 text-sm text-text-tertiary">{CONTACT_EMPTY_MESSAGE}</p> : null}
        </div>
      </div>
    </Dialog>
  );
}
