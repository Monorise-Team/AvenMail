"use client";

import { editorText, errorMessage } from "@aven/client/display";
import type { MailTemplate, TemplateScope } from "@aven/contracts";
import {
  Banner,
  Button,
  ConfirmDialog,
  EmptyState,
  SettingRow,
  SettingSection,
  Skeleton,
  useToast,
} from "@monorise-team/ui";
import { PencilLine, Plus, RefreshCw, ShieldAlert, Trash2 } from "lucide-react";
import { useState } from "react";
import { cleanTemplate } from "../lib/html.js";
import { useCompanySignature, useRemoveTemplate, useSaveCompanySignature, useTemplates } from "../lib/templates.js";
import { CompanySignatureDialog, TemplateDialog } from "./TemplateDialogs.js";

type Task =
  | { kind: "edit"; scope: TemplateScope; template?: MailTemplate }
  | { kind: "remove"; template: MailTemplate }
  | { kind: "signature" }
  | { kind: "removeSignature" };

/** Jeden wiersz z tekstu szablonu albo podpisu. */
const inOneLine = (content: string): string => editorText(cleanTemplate(content)).replace(/\s+/g, " ").trim();

/** „Ustawienia”, „Szablony”: osobiste, firmowe i podpis firmowy. */
export function TemplateSettings({ canManage }: { canManage: boolean }) {
  const { toast } = useToast();
  const templates = useTemplates();
  const signature = useCompanySignature();
  const removeTemplate = useRemoveTemplate();
  const saveSignature = useSaveCompanySignature();
  const [task, setTask] = useState<Task | null>(null);
  const close = () => setTask(null);
  const failed = removeTemplate.error ?? saveSignature.error;

  if (templates.isPending || signature.isPending) return <Skeleton className="h-36 w-full" />;
  const loadError = templates.data ? signature.data === undefined && signature.error : templates.error;
  if (loadError) {
    return (
      <EmptyState
        icon={<ShieldAlert />}
        title="Nie udało się pobrać szablonów"
        description={errorMessage(loadError)}
        action={
          <Button
            variant="primary"
            icon={<RefreshCw />}
            onClick={() => void Promise.all([templates.refetch(), signature.refetch()])}
          >
            Spróbuj ponownie
          </Button>
        }
      />
    );
  }

  const list = (scope: TemplateScope, editable: boolean, empty: string) => {
    const items = templates.data?.filter((template) => template.scope === scope) ?? [];
    if (!items.length) return <p className="text-sm text-text-secondary">{empty}</p>;
    return (
      <ul className="flex flex-col gap-3" aria-label={scope === "company" ? "Szablony firmowe" : "Moje szablony"}>
        {items.map((template) => (
          <li key={template.id}>
            <SettingRow
              className="[&>:first-child]:basis-48"
              label={<span className="font-medium text-text-primary">{template.name}</span>}
              description={
                <span className="block truncate">
                  {[template.subject, inOneLine(template.content)].filter(Boolean).join(" · ")}
                </span>
              }
              control={
                editable ? (
                  <div className="flex gap-1">
                    <Button
                      variant="secondary"
                      icon={<PencilLine aria-hidden />}
                      aria-label={`Zmień szablon ${template.name}`}
                      onClick={() => setTask({ kind: "edit", scope, template })}
                    >
                      Zmień
                    </Button>
                    <Button
                      variant="secondary"
                      icon={<Trash2 aria-hidden />}
                      aria-label={`Usuń szablon ${template.name}`}
                      onClick={() => setTask({ kind: "remove", template })}
                    >
                      Usuń
                    </Button>
                  </div>
                ) : null
              }
            />
          </li>
        ))}
      </ul>
    );
  };
  const add = (scope: TemplateScope, label: string) => (
    <Button variant="outline" icon={<Plus aria-hidden />} onClick={() => setTask({ kind: "edit", scope })}>
      {label}
    </Button>
  );

  return (
    <div className="flex flex-col gap-8">
      {failed ? (
        <Banner
          tone="danger"
          message={errorMessage(failed)}
          onDismiss={() => {
            removeTemplate.reset();
            saveSignature.reset();
          }}
        />
      ) : null}
      <SettingSection title="Moje szablony" description="Widzisz je tylko Ty.">
        {list("personal", true, "Nie masz jeszcze szablonów.")}
        {add("personal", "Nowy szablon")}
      </SettingSection>
      <SettingSection
        title="Szablony firmowe"
        description="Widzi je każda osoba w firmie, która może wysyłać wiadomości."
      >
        {list("company", canManage, "Firma nie ma jeszcze wspólnych szablonów.")}
        {canManage ? (
          add("company", "Nowy szablon firmowy")
        ) : (
          <p className="text-xs text-text-tertiary">Zmienia je osoba, która ma do tego prawo w całej firmie.</p>
        )}
      </SettingSection>
      <SettingSection
        title="Podpis firmowy"
        description="Wspólny wzór podpisu. Każda osoba może wstawić go w ustawieniach swojej skrzynki."
      >
        {signature.data ? (
          <p className="text-sm whitespace-pre-line text-text-primary">{editorText(cleanTemplate(signature.data))}</p>
        ) : (
          <p className="text-sm text-text-secondary">Firma nie ma jeszcze wspólnego podpisu.</p>
        )}
        {canManage ? (
          <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              icon={signature.data ? <PencilLine aria-hidden /> : <Plus aria-hidden />}
              aria-label={signature.data ? "Zmień podpis firmowy" : undefined}
              onClick={() => setTask({ kind: "signature" })}
            >
              {signature.data ? "Zmień" : "Dodaj podpis"}
            </Button>
            {signature.data ? (
              <Button
                variant="secondary"
                icon={<Trash2 aria-hidden />}
                aria-label="Usuń podpis firmowy"
                onClick={() => setTask({ kind: "removeSignature" })}
              >
                Usuń
              </Button>
            ) : null}
          </div>
        ) : null}
      </SettingSection>

      {task?.kind === "edit" ? <TemplateDialog scope={task.scope} template={task.template} onClose={close} /> : null}
      {task?.kind === "signature" ? (
        <CompanySignatureDialog signature={signature.data ?? null} onClose={close} />
      ) : null}
      <ConfirmDialog
        open={task?.kind === "remove"}
        onOpenChange={(open) => (open ? undefined : close())}
        title="Usunąć szablon?"
        description={
          task?.kind === "remove"
            ? `„${task.template.name}”. ${task.template.scope === "company" ? "Zniknie u wszystkich osób w firmie." : "Wysłane wiadomości zostają bez zmian."}`
            : null
        }
        confirmLabel="Usuń"
        danger
        onConfirm={() => {
          if (task?.kind !== "remove") return;
          removeTemplate.mutate(task.template.id, { onSuccess: () => toast({ title: "Szablon usunięty" }) });
        }}
      />
      <ConfirmDialog
        open={task?.kind === "removeSignature"}
        onOpenChange={(open) => (open ? undefined : close())}
        title="Usunąć podpis firmowy?"
        description="Podpisy już wstawione do skrzynek zostają bez zmian."
        confirmLabel="Usuń"
        danger
        onConfirm={() => saveSignature.mutate("", { onSuccess: () => toast({ title: "Podpis firmowy usunięty" }) })}
      />
    </div>
  );
}
