"use client";

import {
  ALL_MAILBOXES_LABEL,
  automaticSteps,
  errorMessage,
  folderLabel,
  folderNodes,
  isUnsubscribeRefused,
  listDate,
  newestMessage,
  NEWSLETTER_SORT_LABELS,
  NEWSLETTER_SORTS,
  newsletterSenders,
  NEWSLETTERS_LABEL,
  permanentRemovalQuestion,
  rowNumber,
  type NewsletterSender,
  type NewsletterSort,
} from "@aven/client/display";
import type { Folder } from "@aven/contracts";
import {
  Avatar,
  Button,
  Card,
  CardHeader,
  Checkbox,
  cn,
  ConfirmDialog,
  Dialog,
  EmptyState,
  Menu,
  MenuCheckboxItem,
  MenuContent,
  MenuItem,
  MenuTrigger,
  SearchField,
  Skeleton,
  useToast,
} from "@monorise-team/ui";
import { useQueries, useQueryClient } from "@tanstack/react-query";
import {
  Archive,
  ArrowDownWideNarrow,
  Check,
  ChevronDown,
  Folder as FolderIcon,
  Mail,
  MailOpen,
  MoreHorizontal,
  Newspaper,
  RefreshCw,
  SearchX,
  ShieldAlert,
  Trash2,
  TriangleAlert,
} from "lucide-react";
import { useRef, useState } from "react";
import { INBOX_PATH } from "../lib/all-mailboxes.js";
import { useMailClient } from "../lib/context.js";
import { useMessageActions } from "../lib/message-actions.js";
import { newslettersQuery, performUnsubscribe, refreshNewsletters, takeNewsletters } from "../lib/newsletters.js";
import { useSavedScroll } from "../lib/saved-scroll.js";
import { UnsubscribeDialog } from "./Unsubscribe.js";

const NONE: ReadonlySet<string> = new Set();
/** W tych folderach nikt nie szuka newsletterów, a w spamie wypisanie potwierdziłoby tylko, że adres działa. */
const SKIPPED_ROLES: readonly Folder["role"][] = ["sent", "drafts", "junk", "trash"];

/** Wybór osoby w widoku. Trzyma go poczta, żeby po powrocie z wiadomości nic nie wracało do początku. */
export interface NewslettersChoice {
  folder: string;
  sort: NewsletterSort;
  text: string;
  /** Nadawcy, z których list osoba już się wypisała. Nigdzie tego nie zapisujemy. */
  unsubscribed: ReadonlySet<string>;
}

export const DEFAULT_NEWSLETTERS_CHOICE: NewslettersChoice = {
  folder: INBOX_PATH,
  sort: "count",
  text: "",
  unsubscribed: NONE,
};

export interface NewslettersViewProps {
  accounts: readonly { id: string; email: string; name: string }[];
  foldersIn: (accountId: string) => readonly Folder[];
  choice: NewslettersChoice;
  onChoose: (change: Partial<NewslettersChoice>) => void;
  onUnsubscribed: (key: string) => void;
  savedScroll: number;
  onLeave: (scroll: number) => void;
  onOpenMessages: (sender: NewsletterSender, folder: string) => void;
  canSend: boolean;
}

const count = (messages: number): string => `${messages} ${messages === 1 ? "wiadomość" : "wiadomości"}`;

/** „Newslettery”: nadawcy, od których da się wypisać, i porządki w ich wiadomościach. */
export function NewslettersView({
  accounts,
  foldersIn,
  choice,
  onChoose,
  onUnsubscribed,
  savedScroll,
  onLeave,
  onOpenMessages,
  canSend,
}: NewslettersViewProps) {
  const { client } = useMailClient();
  const queryClient = useQueryClient();
  const { folder, sort, text, unsubscribed } = choice;
  const several = accounts.length > 1;
  const folders = several ? [] : foldersIn(accounts[0]?.id ?? "");
  const current = folders.find(({ path }) => path === folder);

  const lists = useQueries({ queries: accounts.map(({ id }) => newslettersQuery(client, queryClient, id, folder)) });
  const loaded = new Map(accounts.map(({ id }, index) => [id, lists[index]?.data]));
  const failed = accounts.flatMap(({ email }, index) => {
    const error = lists[index]?.error;
    return error ? [{ email, reason: errorMessage(error) }] : [];
  });
  const fetching = lists.some(({ isFetching }) => isFetching);
  const everyone = newsletterSenders(loaded, sort, "");
  const senders = newsletterSenders(loaded, sort, text);

  const [checkedKeys, setCheckedKeys] = useState(NONE);
  const checked = senders.filter(({ key }) => checkedKeys.has(key));
  const check = (key: string, on: boolean) =>
    setCheckedKeys((keys) => new Set(on ? [...keys, key] : [...keys].filter((other) => other !== key)));

  const actions = useMessageActions({
    accountIds: accounts.map(({ id }) => id),
    folder,
    foldersIn,
    emailOf: (id) => accounts.find((account) => account.id === id)?.email,
    onTaken: (uids, accountId, from) => takeNewsletters(queryClient, accountId, from, uids),
  });
  const rowsOf = (chosen: readonly NewsletterSender[]) =>
    chosen.flatMap(({ accountId, uids }) => {
      const mailbox = accounts.findIndex(({ id }) => id === accountId);
      return uids.map((uid) => rowNumber(mailbox, uid));
    });

  /** Nadawcy, o których wypisanie pyta otwarte okno; `turn` zaczyna każde okno od pierwszego sposobu. */
  const [leaving, setLeaving] = useState<{ senders: readonly NewsletterSender[]; open: boolean; turn: number }>({
    senders: [],
    open: false,
    turn: 0,
  });
  const leave = (chosen: readonly NewsletterSender[]) =>
    setLeaving(({ turn }) => ({ senders: chosen, open: true, turn: turn + 1 }));
  const closeLeaving = (open: boolean) => setLeaving((last) => ({ ...last, open }));
  const single = leaving.senders.length === 1 ? leaving.senders[0] : undefined;

  const scroller = useSavedScroll(savedScroll, onLeave);
  const toLeave = checked.filter(({ key }) => !unsubscribed.has(key));

  return (
    <Card surface="reading" className="flex min-w-0 flex-1 flex-col">
      <CardHeader className="justify-between gap-3">
        <h1 className="flex min-w-0 items-baseline gap-2 text-sm font-semibold">
          {NEWSLETTERS_LABEL}
          <span className="truncate text-xs font-normal text-text-tertiary">
            {several ? ALL_MAILBOXES_LABEL : accounts[0]?.email}
          </span>
        </h1>
        <Button
          iconOnly
          variant="ghost"
          aria-label="Odśwież"
          disabled={fetching}
          onClick={() => void refreshNewsletters(queryClient)}
        >
          <RefreshCw className={fetching ? "animate-spin" : undefined} />
        </Button>
      </CardHeader>

      <div className="flex flex-col gap-2 border-b border-border-secondary px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <SearchField
            className="min-w-48 flex-1"
            value={text}
            placeholder="Szukaj nadawcy"
            aria-label="Szukaj nadawcy"
            onChange={(event) => onChoose({ text: event.target.value })}
          />
          <div className="flex max-w-full min-w-0 items-center gap-2">
            {folders.length > 0 ? (
              <Menu>
                <MenuTrigger asChild>
                  <Button variant="secondary" icon={<FolderIcon />} className="min-w-0 shrink">
                    <span className="min-w-0 truncate">{current ? folderLabel(current) : folder}</span>
                    <ChevronDown aria-hidden className="size-3.5 shrink-0" />
                  </Button>
                </MenuTrigger>
                <MenuContent align="end" className="max-h-80 w-64 overflow-y-auto">
                  {folderNodes(folders)
                    .filter((node) => !SKIPPED_ROLES.includes(node.folder.role))
                    .map(({ folder: { path }, pathLabel }) => (
                      <MenuCheckboxItem
                        key={path}
                        checked={folder === path}
                        onSelect={() => onChoose({ folder: path })}
                      >
                        {pathLabel}
                      </MenuCheckboxItem>
                    ))}
                </MenuContent>
              </Menu>
            ) : null}
            <Menu>
              <MenuTrigger asChild>
                <Button variant="secondary" icon={<ArrowDownWideNarrow />} className="shrink-0">
                  {NEWSLETTER_SORT_LABELS[sort]}
                  <ChevronDown aria-hidden className="size-3.5 shrink-0" />
                </Button>
              </MenuTrigger>
              <MenuContent align="end" className="w-56">
                {NEWSLETTER_SORTS.map((item) => (
                  <MenuCheckboxItem key={item} checked={sort === item} onSelect={() => onChoose({ sort: item })}>
                    {NEWSLETTER_SORT_LABELS[item]}
                  </MenuCheckboxItem>
                ))}
              </MenuContent>
            </Menu>
          </div>
        </div>
        {senders.length > 0 ? (
          <div className="flex min-h-8 flex-wrap items-center justify-between gap-2">
            <Checkbox
              checked={checked.length === senders.length ? true : checked.length > 0 ? "indeterminate" : false}
              onCheckedChange={() =>
                setCheckedKeys(checked.length === senders.length ? NONE : new Set(senders.map(({ key }) => key)))
              }
              label={checked.length ? `Zaznaczono: ${checked.length}` : `Nadawcy: ${senders.length}`}
            />
            {checked.length > 0 ? (
              <div className="flex items-center gap-1">
                {toLeave.length > 0 ? (
                  <Button size="sm" variant="primary" onClick={() => leave(toLeave)}>
                    Wypisz się
                  </Button>
                ) : null}
                <Button size="sm" variant="ghost" icon={<Trash2 />} onClick={() => actions.remove(rowsOf(checked))}>
                  Przenieś do Kosza
                </Button>
              </div>
            ) : null}
          </div>
        ) : null}
      </div>

      <div ref={scroller} className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-2 pt-3">
        {everyone.length > 0 || several
          ? failed.map(({ email, reason }) => (
              <p key={email} role="status" className="flex items-start gap-2 px-2 text-xs text-text-secondary">
                <TriangleAlert aria-hidden className="mt-px size-3.5 shrink-0 text-warning" />
                <span className="min-w-0">{`Bez newsletterów ze skrzynki ${email}. ${reason}`}</span>
              </p>
            ))
          : null}
        {everyone.length === 0 && lists.some(({ isPending }) => isPending) ? (
          <div role="status" aria-label="Szukanie newsletterów" className="flex flex-col gap-3 px-2">
            {Array.from({ length: 8 }, (_, index) => (
              <Skeleton key={index} className="h-12" />
            ))}
          </div>
        ) : everyone.length === 0 && failed.length === accounts.length ? (
          <EmptyState
            icon={<ShieldAlert />}
            title="Nie udało się pobrać newsletterów"
            description={failed[0]?.reason}
            action={
              <Button variant="secondary" disabled={fetching} onClick={() => void refreshNewsletters(queryClient)}>
                Spróbuj ponownie
              </Button>
            }
          />
        ) : everyone.length === 0 ? (
          <EmptyState
            icon={<Newspaper />}
            title="Nie ma tu newsletterów"
            description="Pojawią się tu nadawcy, z których list da się wypisać i którzy pisali w ostatnim roku."
          />
        ) : senders.length === 0 ? (
          <EmptyState
            icon={<SearchX />}
            title="Nic nie pasuje"
            description="Nie ma nadawcy z taką nazwą ani adresem."
            action={
              <Button variant="secondary" onClick={() => onChoose({ text: "" })}>
                Pokaż wszystkich
              </Button>
            }
          />
        ) : (
          <>
            <ul className="flex flex-col gap-0.5">
              {senders.map((sender) => (
                <SenderRow
                  key={sender.key}
                  sender={sender}
                  mailbox={several ? accounts.find(({ id }) => id === sender.accountId)?.name : undefined}
                  checked={checkedKeys.has(sender.key)}
                  onCheck={(on) => check(sender.key, on)}
                  unsubscribed={unsubscribed.has(sender.key)}
                  onUnsubscribe={() => leave([sender])}
                  onOpenMessages={() => onOpenMessages(sender, folder)}
                  onMarkRead={() => actions.setFlags(rowsOf([sender]), { seen: true })}
                  onArchive={actions.archive && (() => actions.archive?.(rowsOf([sender])))}
                  onRemove={() => actions.remove(rowsOf([sender]))}
                />
              ))}
            </ul>
            <p className="px-2 pb-2 text-center text-xs text-text-tertiary">
              Nadawcy z ostatniego roku. Zwykłych wiadomości, np. o zamówieniach, nie liczymy ani nie przenosimy.
            </p>
          </>
        )}
      </div>

      {single ? (
        <UnsubscribeDialog
          key={leaving.turn}
          name={single.name}
          accountId={single.accountId}
          message={newestMessage(single, folder)}
          options={single.unsubscribe}
          canSend={canSend}
          open={leaving.open}
          onOpenChange={closeLeaving}
          onDone={() => onUnsubscribed(single.key)}
        />
      ) : leaving.senders.length > 1 ? (
        <LeaveManyDialog
          key={leaving.turn}
          senders={leaving.senders}
          folder={folder}
          canSend={canSend}
          open={leaving.open}
          onOpenChange={closeLeaving}
          onDone={onUnsubscribed}
        />
      ) : null}
      <ConfirmDialog
        open={actions.asked !== null}
        onOpenChange={(open) => {
          if (!open) actions.cancelRemoval();
        }}
        title="Usunąć na stałe?"
        description={permanentRemovalQuestion(actions.asked?.length ?? 1)}
        confirmLabel="Usuń na stałe"
        danger
        onConfirm={actions.confirmRemoval}
      />
    </Card>
  );
}

function SenderRow({
  sender,
  mailbox,
  checked,
  onCheck,
  unsubscribed,
  onUnsubscribe,
  onOpenMessages,
  onMarkRead,
  onArchive,
  onRemove,
}: {
  sender: NewsletterSender;
  /** Nazwa skrzynki, gdy nadawcy są z kilku. */
  mailbox: string | undefined;
  checked: boolean;
  onCheck: (checked: boolean) => void;
  unsubscribed: boolean;
  onUnsubscribe: () => void;
  onOpenMessages: () => void;
  onMarkRead: () => void;
  onArchive?: () => void;
  onRemove: () => void;
}) {
  const { name, from, uids, unread, date, subject } = sender;
  const amount = [count(uids.length), ...(unread ? [`nieprzeczytane: ${unread}`] : [])].join(", ");
  return (
    <li
      className={cn(
        "flex items-center gap-3 rounded-row py-1.5 pr-1 pl-2",
        checked ? "bg-bg-selected" : "hover:bg-bg-hover",
      )}
    >
      <Checkbox checked={checked} onCheckedChange={(on) => onCheck(on === true)} aria-label={`Zaznacz: ${name}`} />
      <div className="flex min-w-0 flex-1 flex-col gap-1 sm:flex-row sm:items-center sm:gap-3">
        <button
          type="button"
          aria-label={`Pokaż wiadomości: ${name}, ${amount}`}
          onClick={onOpenMessages}
          className="flex min-w-0 items-center gap-3 rounded-row text-left sm:flex-1 focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none"
        >
          <Avatar name={name} seed={from.address} />
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="flex min-w-0 items-baseline gap-2">
              <span className="truncate text-sm font-medium">{name}</span>
              {name === from.address ? null : (
                <span className="hidden truncate text-xs text-text-tertiary sm:block">{from.address}</span>
              )}
            </span>
            <span className="truncate text-xs text-text-secondary">
              {[mailbox, amount].filter(Boolean).join(" · ")}
            </span>
            <span className="truncate text-xs text-text-tertiary">{`${listDate(date)} · ${subject || "(bez tematu)"}`}</span>
          </span>
        </button>
        {unsubscribed ? (
          <span className="ml-11 flex h-7 items-center gap-1.5 text-xs text-text-secondary sm:ml-0 sm:px-2">
            <Check aria-hidden className="size-3.5 text-success" />
            Wypisano
          </span>
        ) : (
          <Button
            size="sm"
            variant="outline"
            aria-label={`Wypisz się: ${name}`}
            onClick={onUnsubscribe}
            className="ml-11 self-start sm:ml-0 sm:self-auto"
          >
            Wypisz się
          </Button>
        )}
      </div>
      <Menu>
        <MenuTrigger asChild>
          <Button iconOnly size="sm" variant="ghost" aria-label={`Więcej: ${name}`}>
            <MoreHorizontal />
          </Button>
        </MenuTrigger>
        <MenuContent align="end" className="w-56">
          <MenuItem icon={<Mail />} onSelect={onOpenMessages}>
            Pokaż wiadomości
          </MenuItem>
          {unread ? (
            <MenuItem icon={<MailOpen />} onSelect={onMarkRead}>
              Oznacz jako przeczytane
            </MenuItem>
          ) : null}
          {onArchive ? (
            <MenuItem icon={<Archive />} onSelect={onArchive}>
              Archiwizuj wiadomości
            </MenuItem>
          ) : null}
          <MenuItem icon={<Trash2 />} danger onSelect={onRemove}>
            Przenieś do Kosza
          </MenuItem>
        </MenuContent>
      </Menu>
    </li>
  );
}

/** Wypisanie z wielu list po jednym potwierdzeniu. Strony nadawcy AvenMail sam nie otwiera. */
function LeaveManyDialog({
  senders,
  folder,
  canSend,
  open,
  onOpenChange,
  onDone,
}: {
  senders: readonly NewsletterSender[];
  folder: string;
  canSend: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDone: (key: string) => void;
}) {
  const { client } = useMailClient();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const plan = senders.map((sender) => ({ sender, steps: automaticSteps(sender, canSend) }));
  const automatic = plan.filter(({ steps }) => steps.length > 0);
  const manual = plan.filter(({ steps }) => steps.length === 0);
  const [progress, setProgress] = useState<number | null>(null);
  const stopped = useRef(false);

  const run = async () => {
    stopped.current = false;
    let done = 0;
    const refused: string[] = [];
    // Po kolei, bo każda prośba to osobne połączenie ze skrzynką i z serwerem nadawcy
    for (const [index, { sender, steps }] of automatic.entries()) {
      if (stopped.current) break;
      setProgress(index + 1);
      let left = false;
      for (const step of steps) {
        try {
          await performUnsubscribe(client, sender.accountId, newestMessage(sender, folder), step);
          left = true;
          break;
        } catch (error) {
          if (!isUnsubscribeRefused(error)) break;
        }
      }
      if (left) {
        done += 1;
        onDone(sender.key);
      } else refused.push(sender.name);
    }
    setProgress(null);
    onOpenChange(false);
    void queryClient.invalidateQueries({ queryKey: ["messages"], refetchType: "none" });
    if (done) {
      toast({
        tone: "success",
        title: `Wypisano z list: ${done}`,
        description: "Nadawcy mogą potrzebować na to kilku dni.",
      });
    }
    if (refused.length) {
      toast({ tone: "warning", title: "Nie udało się wypisać", description: refused.join(", ") });
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (progress === null) onOpenChange(next);
      }}
      title="Wypisać się z zaznaczonych list?"
      description={
        !automatic.length
          ? "Z tych list wypiszesz się tylko na stronach nadawców."
          : automatic.some(({ steps }) => steps.length > 1)
            ? "AvenMail wyśle prośbę do każdego z tych nadawców, a gdy ktoś ją odrzuci, wyśle mu wiadomość e-mail."
            : "AvenMail wyśle prośbę do każdego z tych nadawców."
      }
      className="max-w-md"
      footer={
        <>
          <Button
            variant="secondary"
            onClick={() => {
              if (progress === null) onOpenChange(false);
              else stopped.current = true;
            }}
          >
            {progress === null ? "Anuluj" : "Zatrzymaj"}
          </Button>
          {automatic.length ? (
            <Button variant="primary" disabled={progress !== null} onClick={() => void run()}>
              {progress === null ? "Wypisz się" : `Wypisywanie ${progress} z ${automatic.length}…`}
            </Button>
          ) : null}
        </>
      }
    >
      <div className="flex max-h-72 flex-col gap-3 overflow-y-auto text-sm">
        {automatic.length ? (
          <ul className="flex flex-col gap-1">
            {automatic.map(({ sender, steps }) => (
              <li key={sender.key} className="flex min-w-0 items-baseline justify-between gap-3">
                <span className="truncate">{sender.name}</span>
                <span className="shrink-0 text-xs text-text-tertiary">
                  {steps[0]!.type === "request" ? "prośba" : "wiadomość e-mail"}
                </span>
              </li>
            ))}
          </ul>
        ) : null}
        {manual.length ? (
          <div className="flex flex-col gap-1">
            <p className="text-xs text-text-secondary">
              Te listy mają tylko stronę do wypisania. Otworzysz ją przyciskiem „Wypisz się” przy nadawcy.
            </p>
            <ul className="flex flex-col gap-1">
              {manual.map(({ sender }) => (
                <li key={sender.key} className="truncate">
                  {sender.name}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>
    </Dialog>
  );
}
