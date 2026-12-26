"use client";

import {
  ALL_MAILBOXES_LABEL,
  errorMessage,
  FILE_FILTER_LABELS,
  FILE_FILTERS,
  FILE_PERIOD_LABELS,
  FILE_PERIODS,
  fileDetails,
  filePerson,
  FILES_LABEL,
  filterFiles,
  folderLabel,
  folderNodes,
  formatSize,
  groupByDate,
  listDate,
  mergeFiles,
  previewType,
  type FileFilter,
  type FilePeriod,
  type LibraryFile,
  type MailFile,
} from "@aven/client/display";
import type { Folder } from "@aven/contracts";
import {
  Button,
  Card,
  CardHeader,
  EmptyState,
  Menu,
  MenuCheckboxItem,
  MenuContent,
  MenuItem,
  MenuSeparator,
  MenuTrigger,
  SearchField,
  Skeleton,
  Tooltip,
  useToast,
} from "@monorise-team/ui";
import { useInfiniteQuery, useQueryClient } from "@tanstack/react-query";
import {
  CalendarDays,
  ChevronDown,
  Download,
  Folder as FolderIcon,
  LayoutGrid,
  List,
  Mail,
  MoreHorizontal,
  Paperclip,
  PenSquare,
  RefreshCw,
  SearchX,
  ShieldAlert,
  TriangleAlert,
} from "lucide-react";
import { useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState } from "react";
import { savedLabel, useDownload, useSeen } from "../lib/attachments.js";
import { useMailClient } from "../lib/context.js";
import { mailboxFilesQuery, refreshFiles, useThumbnail } from "../lib/mailbox-files.js";
import { changePreferences, usePreferences } from "../lib/preferences.js";
import { AttachmentPreview } from "./AttachmentPreview.js";
import { FILE_CORNER, FILE_GRID, FileCover, FileTile } from "./Attachments.js";
import { FileIcon } from "./FileIcon.js";

/** Tyle stron doczytuje się samo przy przewijaniu; o kolejne trzeba poprosić, bo każda przeszukuje skrzynkę. */
const AUTO_PAGES = 5;
/** Miniatury plików, które tylko przemknęły przy przewijaniu, nie pobierają się. */
const THUMBNAIL_DELAY_MS = 150;
const MAIN_FOLDERS_LABEL = "Odebrane, Wysłane i Archiwum";
const ACTIVE = "bg-bg-selected text-accent-strong hover:bg-bg-selected hover:text-accent-strong";

/** Wybór osoby w widoku. Trzyma go poczta, żeby po powrocie z wiadomości nic nie wracało do początku. */
export interface FilesChoice {
  folder: string | null;
  period: FilePeriod;
  filter: FileFilter;
  text: string;
}

export const DEFAULT_FILES_CHOICE: FilesChoice = { folder: null, period: "year", filter: "all", text: "" };

export interface FilesViewProps {
  accounts: readonly { id: string; email: string; name: string }[];
  /** Foldery skrzynki; puste, gdy pliki są z kilku skrzynek. */
  folders: readonly Folder[];
  choice: FilesChoice;
  onChoose: (change: Partial<FilesChoice>) => void;
  /** Miejsce, do którego przewinięto spis przed otwarciem wiadomości. */
  savedScroll: number;
  onLeave: (scroll: number) => void;
  onOpenMessage: (file: LibraryFile) => void;
  /** Nowa wiadomość z tym plikiem; bez prawa do wysyłania jej nie ma. */
  onSend?: (file: LibraryFile) => void;
}

/** „Załączniki”: pliki ze wszystkich wiadomości w jednym miejscu, od najnowszych. */
export function FilesView({
  accounts,
  folders,
  choice,
  onChoose,
  savedScroll,
  onLeave,
  onOpenMessage,
  onSend,
}: FilesViewProps) {
  const { client } = useMailClient();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const { filesLayout } = usePreferences();
  const { folder, period, filter, text } = choice;
  const accountIds = useMemo(() => accounts.map(({ id }) => id), [accounts]);
  const several = accounts.length > 1;

  const query = useInfiniteQuery(mailboxFilesQuery(client, queryClient, accountIds, folder, period));
  const { data, error, isPending, isFetching, hasNextPage, isFetchingNextPage, isFetchNextPageError, fetchNextPage } =
    query;
  const library = useMemo(() => mergeFiles(data?.pages ?? [], accountIds), [accountIds, data]);
  const files = useMemo(() => filterFiles(library.files, filter, text), [filter, library, text]);
  const groups = useMemo(() => groupByDate(files, ({ message }) => message.date), [files]);
  const narrowed = filter !== "all" || text.trim() !== "";

  const [previewKey, setPreviewKey] = useState<string | null>(null);
  const previewed = files.find(({ file }) => file.key === previewKey);
  const itemOf = (file: MailFile) => library.files.find((item) => item.file.key === file.key);
  const { download, pending, status } = useDownload((file) => itemOf(file)?.accountId ?? "");
  const busy = pending.length > 0;
  const save = (file: MailFile) =>
    download([file], {
      onSuccess: (saved) => {
        const title = savedLabel(saved);
        if (title) toast({ title });
      },
      onError: (reason) =>
        toast({ tone: "danger", title: "Nie udało się pobrać pliku", description: errorMessage(reason) }),
    });

  const scroller = useRef<HTMLDivElement>(null);
  const restoreScroll = useEffectEvent(() => {
    if (scroller.current) scroller.current.scrollTop = savedScroll;
  });
  const leave = useEffectEvent((scroll: number) => onLeave(scroll));
  useLayoutEffect(() => {
    const element = scroller.current;
    restoreScroll();
    return () => leave(element?.scrollTop ?? 0);
  }, []);

  /** Koniec spisu: gdy go widać, doczytuje się następna strona. */
  const end = useRef<HTMLDivElement>(null);
  const loaded = data?.pages.length ?? 0;
  const automatic = hasNextPage && !isFetching && !isFetchNextPageError && loaded < AUTO_PAGES;
  useEffect(() => {
    if (!automatic || !end.current || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) void fetchNextPage();
      },
      { root: scroller.current, rootMargin: "600px" },
    );
    observer.observe(end.current);
    return () => observer.disconnect();
  }, [automatic, fetchNextPage, loaded]);

  const folderName = (path: string) => {
    const found = folders.find((item) => item.path === path);
    return found ? folderLabel(found) : path;
  };
  const mailboxOf = ({ accountId }: LibraryFile) => accounts.find(({ id }) => id === accountId);
  const entry = (item: LibraryFile) => {
    const { file, message } = item;
    const mailbox = mailboxOf(item);
    const shown = previewType(file) !== null;
    const person = filePerson(item, mailbox?.email);
    const date = listDate(message.date);
    return {
      file,
      person,
      date,
      subject: message.subject || "(bez tematu)",
      details: pending.includes(file)
        ? "Pobieranie…"
        : [fileDetails(file), ...(several && mailbox ? [mailbox.name] : [])].join(" · "),
      label: `${shown ? "Pokaż" : "Pobierz"} ${file.name}, ${person}, ${date}, ${formatSize(file.size)}`,
      disabled: !shown && busy,
      onOpen: () => (shown ? setPreviewKey(file.key) : save(file)),
      menu: (
        <MenuContent align="end" className="w-60">
          <MenuItem icon={<Mail />} onSelect={() => onOpenMessage(item)}>
            Pokaż wiadomość
          </MenuItem>
          <MenuItem icon={<Download />} disabled={busy} onSelect={() => save(file)}>
            Pobierz
          </MenuItem>
          {onSend ? (
            <MenuItem icon={<PenSquare />} onSelect={() => onSend(item)}>
              Wyślij w nowej wiadomości
            </MenuItem>
          ) : null}
        </MenuContent>
      ),
    };
  };

  const layoutLabel = filesLayout === "grid" ? "Pokaż jako listę" : "Pokaż miniatury";
  return (
    <Card surface="reading" className="flex min-w-0 flex-1 flex-col">
      <CardHeader className="justify-between gap-3">
        <h1 className="flex min-w-0 items-baseline gap-2 text-sm font-semibold">
          {FILES_LABEL}
          <span className="truncate text-xs font-normal text-text-tertiary">
            {several ? ALL_MAILBOXES_LABEL : accounts[0]?.email}
          </span>
        </h1>
        <div className="flex shrink-0 items-center gap-0.5">
          <Tooltip content={layoutLabel}>
            <Button
              iconOnly
              variant="ghost"
              aria-label={layoutLabel}
              onClick={() => changePreferences({ filesLayout: filesLayout === "grid" ? "list" : "grid" })}
            >
              {filesLayout === "grid" ? <List /> : <LayoutGrid />}
            </Button>
          </Tooltip>
          <Button
            iconOnly
            variant="ghost"
            aria-label="Odśwież"
            disabled={isFetching}
            onClick={() => void refreshFiles(queryClient)}
          >
            <RefreshCw className={isFetching ? "animate-spin" : undefined} />
          </Button>
        </div>
      </CardHeader>

      <div className="flex flex-col gap-2 border-b border-border-secondary px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <SearchField
            className="min-w-48 flex-1"
            value={text}
            placeholder="Szukaj po nazwie, osobie albo temacie"
            aria-label="Szukaj załączników"
            onChange={(event) => onChoose({ text: event.target.value })}
          />
          <div className="flex max-w-full min-w-0 items-center gap-2">
            {several ? null : (
              <Menu>
                <MenuTrigger asChild>
                  <Button variant="secondary" icon={<FolderIcon />} className="min-w-0 shrink">
                    <span className="min-w-0 truncate">{folder ? folderName(folder) : MAIN_FOLDERS_LABEL}</span>
                    <ChevronDown aria-hidden className="size-3.5 shrink-0" />
                  </Button>
                </MenuTrigger>
                <MenuContent align="end" className="max-h-80 w-72 overflow-y-auto">
                  <MenuCheckboxItem checked={!folder} onSelect={() => onChoose({ folder: null })}>
                    {MAIN_FOLDERS_LABEL}
                  </MenuCheckboxItem>
                  <MenuSeparator />
                  {folderNodes(folders).map(({ folder: { path }, pathLabel }) => (
                    <MenuCheckboxItem key={path} checked={folder === path} onSelect={() => onChoose({ folder: path })}>
                      {pathLabel}
                    </MenuCheckboxItem>
                  ))}
                </MenuContent>
              </Menu>
            )}
            <Menu>
              <MenuTrigger asChild>
                <Button variant="secondary" icon={<CalendarDays />} className="shrink-0">
                  {FILE_PERIOD_LABELS[period]}
                  <ChevronDown aria-hidden className="size-3.5 shrink-0" />
                </Button>
              </MenuTrigger>
              <MenuContent align="end" className="w-48">
                {FILE_PERIODS.map((item) => (
                  <MenuCheckboxItem key={item} checked={period === item} onSelect={() => onChoose({ period: item })}>
                    {FILE_PERIOD_LABELS[item]}
                  </MenuCheckboxItem>
                ))}
              </MenuContent>
            </Menu>
          </div>
        </div>
        <div role="group" aria-label="Rodzaj plików" className="flex flex-wrap gap-1">
          {FILE_FILTERS.map((item) => (
            <Button
              key={item}
              size="sm"
              variant="ghost"
              aria-pressed={filter === item}
              className={filter === item ? ACTIVE : undefined}
              onClick={() => onChoose({ filter: item })}
            >
              {FILE_FILTER_LABELS[item]}
            </Button>
          ))}
        </div>
      </div>

      <div ref={scroller} className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-4">
        {library.failed.map(({ accountId, error: reason }) => (
          <p key={accountId} role="status" className="flex items-start gap-2 text-xs text-text-secondary">
            <TriangleAlert aria-hidden className="mt-px size-3.5 shrink-0 text-warning" />
            <span className="min-w-0">
              {`Bez plików ze skrzynki ${accounts.find(({ id }) => id === accountId)?.email ?? ""}. ${reason}`}
            </span>
          </p>
        ))}
        {isPending ? (
          <div role="status" aria-label="Pobieranie spisu plików" className={FILE_GRID}>
            {Array.from({ length: 12 }, (_, index) => (
              <Skeleton key={index} className="h-40 rounded-card" />
            ))}
          </div>
        ) : error && !data ? (
          <EmptyState
            icon={<ShieldAlert />}
            title="Nie udało się pobrać spisu plików"
            description={errorMessage(error)}
            action={
              <Button variant="secondary" disabled={isFetching} onClick={() => void refreshFiles(queryClient)}>
                Spróbuj ponownie
              </Button>
            }
          />
        ) : files.length === 0 && narrowed ? (
          <EmptyState
            icon={<SearchX />}
            title="Nic nie pasuje"
            description={
              hasNextPage
                ? "Wśród pokazanych dotąd plików nie ma takiego. Możesz sprawdzić starsze."
                : "Zmień szukany tekst, rodzaj plików albo okres."
            }
            action={
              <Button variant="secondary" onClick={() => onChoose({ filter: "all", text: "" })}>
                Pokaż wszystkie
              </Button>
            }
          />
        ) : files.length === 0 ? (
          <EmptyState
            icon={<Paperclip />}
            title="Nie ma tu załączników"
            description={
              period === "all"
                ? "Pojawią się tu pliki z wiadomości, które wyślesz albo dostaniesz."
                : "W wybranym okresie nie było wiadomości z plikami."
            }
          />
        ) : (
          groups.map((group) => (
            <section key={group.id} aria-label={group.title} className="flex flex-col gap-2">
              <h2 className="text-xs font-semibold text-text-secondary">{group.title}</h2>
              {filesLayout === "grid" ? (
                <ul className={FILE_GRID}>
                  {group.items.map((item) => {
                    const { file, person, date, details, label, disabled, onOpen, menu } = entry(item);
                    return (
                      <FileTile
                        key={file.key}
                        file={file}
                        cover={<LibraryCover item={item} />}
                        label={label}
                        disabled={disabled}
                        onOpen={onOpen}
                        corner={
                          <Menu>
                            <MenuTrigger asChild>
                              <Button iconOnly size="sm" className={FILE_CORNER} aria-label={`Więcej: ${file.name}`}>
                                <MoreHorizontal />
                              </Button>
                            </MenuTrigger>
                            {menu}
                          </Menu>
                        }
                      >
                        <span className="flex gap-1 text-xs text-text-secondary">
                          <span className="truncate">{person}</span>
                          <span className="shrink-0">{`· ${date}`}</span>
                        </span>
                        <span className="truncate text-xs text-text-tertiary">{details}</span>
                      </FileTile>
                    );
                  })}
                </ul>
              ) : (
                <ul className="-mx-2 flex flex-col gap-0.5">
                  {group.items.map((item) => {
                    const { file, person, date, subject, details, label, disabled, onOpen, menu } = entry(item);
                    return (
                      <li key={file.key} className="flex items-center gap-1 rounded-row pr-1 hover:bg-bg-hover">
                        <button
                          type="button"
                          title={file.name}
                          aria-label={label}
                          disabled={disabled}
                          onClick={onOpen}
                          className="flex min-w-0 flex-1 items-center gap-3 rounded-row px-2 py-1.5 text-left focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none"
                        >
                          <FileIcon file={file} className="size-9" />
                          <span className="flex min-w-0 flex-1 flex-col">
                            <span className="truncate text-sm">{file.name}</span>
                            <span className="truncate text-xs text-text-secondary">{`${person} · ${subject}`}</span>
                          </span>
                          <span className="flex max-w-[40%] shrink-0 flex-col items-end text-xs text-text-tertiary">
                            <span className="tabular-nums">{date}</span>
                            <span className="max-w-full truncate">{details}</span>
                          </span>
                        </button>
                        <Menu>
                          <MenuTrigger asChild>
                            <Button iconOnly size="sm" variant="ghost" aria-label={`Więcej: ${file.name}`}>
                              <MoreHorizontal />
                            </Button>
                          </MenuTrigger>
                          {menu}
                        </Menu>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          ))
        )}
        <div ref={end} className="flex flex-col items-center gap-2 text-center text-xs text-text-tertiary empty:hidden">
          {isFetchNextPageError ? <p role="alert">{errorMessage(error)}</p> : null}
          {hasNextPage ? (
            <Button variant="ghost" disabled={isFetchingNextPage} onClick={() => void fetchNextPage()}>
              {isFetchingNextPage ? "Ładowanie…" : "Pokaż starsze"}
            </Button>
          ) : data && period !== "all" ? (
            <Button variant="ghost" onClick={() => onChoose({ period: "all" })}>
              Szukaj też w starszych wiadomościach
            </Button>
          ) : null}
        </div>
      </div>

      {previewed ? (
        <AttachmentPreview
          accountId={previewed.accountId}
          files={files.flatMap(({ file }) => (previewType(file) !== null ? [file] : []))}
          current={previewed.file}
          status={status}
          downloading={busy}
          onChange={({ key }) => setPreviewKey(key)}
          onDownload={(file) => download([file])}
          onClose={() => setPreviewKey(null)}
          action={
            <Button variant="secondary" size="md" icon={<Mail />} onClick={() => onOpenMessage(previewed)}>
              Pokaż wiadomość
            </Button>
          }
        />
      ) : null}
    </Card>
  );
}

function LibraryCover({ item }: { item: LibraryFile }) {
  const { ref, seen } = useSeen<HTMLSpanElement>(THUMBNAIL_DELAY_MS);
  const { image, loading } = useThumbnail(item, seen);
  return <FileCover file={item.file} frame={ref} image={image} loading={loading} iconClass="size-14" />;
}
