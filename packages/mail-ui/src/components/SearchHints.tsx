"use client";

import {
  insertSearchCondition,
  matchingSearchConditions,
  SEARCH_MAX_LENGTH,
  type SearchConditionHint,
} from "@aven/client/display";
import { cn, SearchField } from "@monorise-team/ui";
import { useId, useState, type RefObject } from "react";

export interface SearchHintsProps {
  inputRef: RefObject<HTMLInputElement | null>;
  value: string;
  placeholder: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
  onClear: () => void;
}

/** Pole wyszukiwania z panelem podpowiedzi warunków (`od:`, `temat:`, `ma:załącznik` i innych). */
export function SearchHints({ inputRef, value, placeholder, onChange, onSubmit, onClear }: SearchHintsProps) {
  const listboxId = useId();
  const [focused, setFocused] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);

  const matches = matchingSearchConditions(value);
  const open = focused && !dismissed && matches.length > 0;

  function applyHint(hint: SearchConditionHint) {
    onChange(insertSearchCondition(value, hint));
    setActiveIndex(-1);
    setDismissed(false);
    inputRef.current?.focus();
  }

  return (
    <div className="relative">
      <SearchField
        ref={inputRef}
        value={value}
        placeholder={placeholder}
        aria-label={placeholder}
        maxLength={SEARCH_MAX_LENGTH}
        shortcut="/"
        aria-expanded={open}
        aria-controls={open ? listboxId : undefined}
        aria-autocomplete="list"
        aria-activedescendant={open && activeIndex >= 0 ? `${listboxId}-${activeIndex}` : undefined}
        onFocus={() => {
          setFocused(true);
          setDismissed(false);
        }}
        onBlur={() => {
          setFocused(false);
          setActiveIndex(-1);
        }}
        onChange={(event) => {
          onChange(event.target.value);
          setDismissed(false);
          setActiveIndex(-1);
        }}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown" && open) {
            event.preventDefault();
            setActiveIndex((current) => (current + 1) % matches.length);
          } else if (event.key === "ArrowUp" && open) {
            event.preventDefault();
            setActiveIndex((current) => (current <= 0 ? matches.length - 1 : current - 1));
          } else if (event.key === "Enter") {
            event.preventDefault();
            const highlighted = open && activeIndex >= 0 ? matches[activeIndex] : undefined;
            if (highlighted) applyHint(highlighted);
            else onSubmit();
          } else if (event.key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            if (open) {
              setDismissed(true);
              setActiveIndex(-1);
            } else {
              onClear();
              setDismissed(false);
              setActiveIndex(-1);
            }
          }
        }}
      />
      {open ? (
        <div
          id={listboxId}
          role="listbox"
          aria-label="Warunki wyszukiwania"
          className="mr-menu mr-animate-menu absolute inset-x-0 top-full z-30 mt-1.5 max-h-72 overflow-y-auto p-1"
        >
          {matches.map((hint, index) => {
            const selected = activeIndex === index;
            return (
              <div
                key={hint.label}
                id={`${listboxId}-${index}`}
                role="option"
                aria-selected={selected}
                className={cn(
                  "mr-row grid cursor-pointer grid-cols-[auto_1fr] items-baseline gap-x-3 px-2.5 py-1.5 text-xs transition-colors",
                  selected
                    ? "bg-bg-selected text-text-primary"
                    : "text-text-secondary hover:bg-bg-hover hover:text-text-primary",
                )}
                onMouseDown={(event) => event.preventDefault()}
                onMouseEnter={() => setActiveIndex(index)}
                onClick={() => applyHint(hint)}
              >
                <span className="font-mono font-medium text-text-primary">{hint.label}</span>
                <span className="truncate">{hint.description}</span>
              </div>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
