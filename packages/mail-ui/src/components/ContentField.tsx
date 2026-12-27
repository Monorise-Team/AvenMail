"use client";

import type { TemplateField } from "@aven/contracts";
import type { Editor } from "@tiptap/react";
import { useId, type ReactNode } from "react";
import { RichText } from "./RichText.js";

/** Edytor z etykietą i podpowiedzią, np. podpis skrzynki albo treść szablonu w „Ustawieniach”. */
export function ContentField({
  editor,
  label,
  hint,
  action,
  fields,
}: {
  editor: Editor;
  label: string;
  hint: ReactNode;
  /** Przycisk po prawej stronie etykiety. */
  action?: ReactNode;
  fields?: readonly TemplateField[];
}) {
  const labelId = useId();
  return (
    <div className="flex flex-col gap-1.5" role="group" aria-labelledby={labelId}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span id={labelId} className="text-sm text-text-secondary">
          {label}
        </span>
        {action}
      </div>
      <RichText editor={editor} fields={fields} className="h-[clamp(7rem,28vh,16rem)]" />
      <p className="text-xs text-text-tertiary">{hint}</p>
    </div>
  );
}
