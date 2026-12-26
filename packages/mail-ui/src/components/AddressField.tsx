"use client";

import {
  addressEntry,
  addressSuggestions,
  addressText,
  chipLabel,
  defaultSuggestion,
  editAddress,
  finishAddress,
  isAddressList,
  pickContact,
  removeAddress,
  typeAddress,
  type AddressChip,
  type AddressEntry,
} from "@aven/client/display";
import type { Contact } from "@aven/contracts";
import { Avatar, cn } from "@monorise-team/ui";
import { CircleAlert, X } from "lucide-react";
import { useEffect, useEffectEvent, useId, useRef, useState, type KeyboardEvent } from "react";

export interface AddressFieldProps {
  label: string;
  /** Początkowy tekst pola; później pole samo pamięta adresy i oddaje je przez `onChange`. */
  defaultValue: string;
  onChange: (value: string) => void;
  contacts: readonly Contact[];
  placeholder?: string;
  autoFocus?: boolean;
}

/**
 * Pole odbiorców: każdy adres to osobny element, a przy pisaniu wysuwają się podpowiedzi z poczty tej skrzynki.
 * Enter albo Tab wybiera podpowiedź, przecinek, średnik i wyjście z pola kończą adres, Backspace usuwa ostatni,
 * a strzałka w lewo przechodzi na wcześniejsze.
 */
export function AddressField({ label, defaultValue, onChange, contacts, placeholder, autoFocus }: AddressFieldProps) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const [entry, setEntry] = useState(() => addressEntry(defaultValue));
  const [focused, setFocused] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  /** Podpowiedź wybrana strzałkami albo myszą; bez niej obowiązuje domyślna. */
  const [chosen, setChosen] = useState<number | null>(null);

  const suggestions = addressSuggestions(entry, contacts);
  const open = focused && !dismissed && suggestions.length > 0;
  const active = chosen ?? defaultSuggestion(entry, suggestions);

  // Okno pisania trafia na stronę dopiero po narysowaniu, a atrybut `autoFocus` działa wcześniej
  useEffect(() => {
    if (autoFocus) input.current?.focus();
  }, [autoFocus]);

  function change(next: AddressEntry) {
    setEntry(next);
    setChosen(null);
    setDismissed(false);
    onChange(addressText(next));
  }

  function remove(index: number) {
    change(removeAddress(entry, index));
    input.current?.focus();
  }

  // Okno pisania słucha Escape na dokumencie, więc otwarta lista musi go przejąć wcześniej
  const dismiss = useEffectEvent((event: globalThis.KeyboardEvent) => {
    if (event.key !== "Escape") return;
    event.preventDefault();
    event.stopPropagation();
    setDismissed(true);
  });
  useEffect(() => {
    if (!open) return;
    const listener = (event: globalThis.KeyboardEvent) => dismiss(event);
    window.addEventListener("keydown", listener, true);
    return () => window.removeEventListener("keydown", listener, true);
  }, [open]);

  const focusChip = (index: number) => {
    const buttons = list.current?.querySelectorAll<HTMLButtonElement>("[data-remove]");
    (buttons?.[index] ?? input.current)?.focus();
  };

  function onInputKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    // Ctrl/⌘ + Enter wysyła wiadomość, a Enter w trakcie wpisywania znaku (IME) zatwierdza znak
    if (event.metaKey || event.ctrlKey || event.nativeEvent.isComposing) return;
    const picked = open ? suggestions[active] : undefined;
    switch (event.key) {
      case "ArrowDown":
      case "ArrowUp": {
        if (!open) return;
        event.preventDefault();
        const step = event.key === "ArrowDown" ? 1 : -1;
        const from = active < 0 && step < 0 ? 0 : active;
        return setChosen((from + step + suggestions.length) % suggestions.length);
      }
      case "Enter":
        // Enter kończy adres; bez tego wysłałby wiadomość
        event.preventDefault();
        return change(picked ? pickContact(entry, picked) : finishAddress(entry));
      case "Tab":
        if (!picked || event.shiftKey) return;
        event.preventDefault();
        return change(pickContact(entry, picked));
      case "Backspace":
        if (entry.typing || !entry.chips.length) return;
        event.preventDefault();
        return change(removeAddress(entry, entry.chips.length - 1));
      case "ArrowLeft":
        if (event.currentTarget.selectionEnd !== 0 || !entry.chips.length) return;
        event.preventDefault();
        return focusChip(entry.chips.length - 1);
    }
  }

  function onChipKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    if (event.key === "ArrowLeft") focusChip(Math.max(0, index - 1));
    else if (event.key === "ArrowRight") focusChip(index + 1);
    else if (event.key === "Backspace" || event.key === "Delete") remove(index);
    else return;
    event.preventDefault();
  }

  return (
    <div className="relative flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm text-text-secondary">
        {label}
      </label>
      <div
        className="flex max-h-30 min-h-9 cursor-text flex-wrap items-center gap-1 overflow-y-auto rounded-control border border-border-primary bg-bg-tertiary px-2 py-1 transition-colors focus-within:border-accent"
        onMouseDown={(event) => {
          // Kliknięcie w puste miejsce pola, a nie w adres, przenosi do pisania
          if (event.target !== event.currentTarget) return;
          event.preventDefault();
          input.current?.focus();
        }}
      >
        {entry.chips.length ? (
          <ul ref={list} id={`${id}-chips`} aria-label={`${label}: wybrane adresy`} className="contents">
            {entry.chips.map((chip, index) => (
              <Chip
                key={chipTitle(chip)}
                chip={chip}
                onEdit={() => {
                  change(editAddress(entry, index));
                  input.current?.focus();
                }}
                onRemove={() => remove(index)}
                onKeyDown={(event) => onChipKeyDown(event, index)}
              />
            ))}
          </ul>
        ) : null}
        <input
          ref={input}
          id={id}
          type="text"
          inputMode="email"
          role="combobox"
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          placeholder={entry.chips.length ? undefined : placeholder}
          value={entry.typing}
          aria-expanded={open}
          aria-autocomplete="list"
          aria-controls={open ? `${id}-list` : undefined}
          aria-activedescendant={open && active >= 0 ? `${id}-${active}` : undefined}
          aria-describedby={entry.chips.length ? `${id}-chips` : undefined}
          className="h-6 min-w-32 flex-1 bg-transparent px-1 text-sm text-text-primary outline-none placeholder:text-text-tertiary"
          onChange={(event) => change(typeAddress(entry, event.target.value))}
          onKeyDown={onInputKeyDown}
          onPaste={(event) => {
            // Pole jednowierszowe skleiłoby listę z osobnych wierszy, np. z arkusza
            const text = event.clipboardData.getData("text/plain");
            if (!isAddressList(text)) return;
            event.preventDefault();
            change(finishAddress(entry, text));
          }}
          onFocus={() => setFocused(true)}
          onBlur={() => {
            setFocused(false);
            if (entry.typing) change(finishAddress(entry));
          }}
        />
      </div>
      {open ? (
        <div
          id={`${id}-list`}
          role="listbox"
          aria-label="Podpowiedzi adresów"
          className="mr-menu mr-animate-menu absolute inset-x-0 top-full z-30 mt-1.5 max-h-72 overflow-y-auto p-1"
        >
          {suggestions.map((contact, index) => (
            <div
              key={contact.address}
              id={`${id}-${index}`}
              role="option"
              aria-selected={index === active}
              aria-label={contact.name ? `${contact.name}, ${contact.address}` : contact.address}
              className={cn(
                "mr-row flex cursor-pointer items-center gap-2.5 px-2 py-1.5 text-sm transition-colors",
                index === active ? "bg-bg-selected" : "hover:bg-bg-hover",
              )}
              // Pole zostaje aktywne, więc wpisany fragment nie zamieni się w błędny adres
              onMouseDown={(event) => event.preventDefault()}
              onMouseEnter={() => setChosen(index)}
              onClick={() => change(pickContact(entry, contact))}
            >
              <Avatar name={contact.name ?? contact.address} seed={contact.address} size="sm" />
              <span className="min-w-0 truncate text-text-primary">{contact.name ?? contact.address}</span>
              {contact.name ? (
                <span className="ml-auto min-w-0 truncate text-xs text-text-tertiary">{contact.address}</span>
              ) : null}
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}

const chipTitle = (chip: AddressChip): string => (chip.kind === "valid" ? chip.address.address : chip.raw);

/** Jeden adres w polu: osoba z krzyżykiem, a błędny adres z ikoną i kliknięciem do poprawienia. */
function Chip({
  chip,
  onEdit,
  onRemove,
  onKeyDown,
}: {
  chip: AddressChip;
  onEdit: () => void;
  onRemove: () => void;
  onKeyDown: (event: KeyboardEvent<HTMLButtonElement>) => void;
}) {
  const name = chipLabel(chip);
  const invalid = chip.kind === "invalid";
  return (
    <li
      className={cn(
        "flex h-6 max-w-full min-w-0 items-center gap-1 rounded-row border bg-bg-secondary pr-0.5 pl-2 text-xs",
        invalid ? "border-danger text-danger" : "border-border-secondary text-text-primary",
      )}
    >
      {invalid ? (
        <button
          type="button"
          tabIndex={-1}
          title="Niepoprawny adres, kliknij, żeby poprawić"
          aria-label={`Popraw niepoprawny adres ${name}`}
          className="flex min-w-0 items-center gap-1"
          onClick={onEdit}
        >
          <CircleAlert aria-hidden className="size-3.5 shrink-0" />
          <span className="truncate">{name}</span>
        </button>
      ) : (
        <span className="truncate" title={chipTitle(chip)}>
          {name}
        </span>
      )}
      <button
        type="button"
        data-remove
        tabIndex={-1}
        aria-label={`Usuń adres ${name}`}
        className="grid size-5 shrink-0 place-items-center rounded-row text-text-tertiary transition-colors outline-none hover:bg-bg-hover hover:text-text-primary focus-visible:bg-bg-selected focus-visible:text-text-primary"
        onClick={onRemove}
        onKeyDown={onKeyDown}
      >
        <X aria-hidden className="size-3.5" />
      </button>
    </li>
  );
}
