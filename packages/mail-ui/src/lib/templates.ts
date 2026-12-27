import type { AvenClient } from "@aven/client";
import type { MailTemplate, TemplateScope } from "@aven/contracts";
import { queryOptions, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMailClient } from "./context.js";

const STALE_MS = 5 * 60_000;
const TEMPLATES = ["templates"];

const byName = (templates: MailTemplate[]): MailTemplate[] =>
  templates.toSorted((a, b) => a.name.localeCompare(b.name, "pl"));

/** Szablony osoby i firmy; pyta o nie tylko ktoś, kto może wysyłać wiadomości albo zmieniać firmowe. */
export function useTemplates() {
  const { client } = useMailClient();
  return useQuery({
    queryKey: TEMPLATES,
    queryFn: () => client.templates.list(),
    staleTime: STALE_MS,
    select: byName,
  });
}

export interface TemplateValues {
  name: string;
  subject: string;
  content: string;
}

/** Zapisuje nowy szablon (`scope`) albo zmienia istniejący (`id`). */
export function useSaveTemplate(target: { scope: TemplateScope; id?: string }) {
  const { client } = useMailClient();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (values: TemplateValues) =>
      target.id
        ? client.templates.update(target.id, values)
        : client.templates.create({ scope: target.scope, ...values }),
    onSuccess: (saved) =>
      queryClient.setQueryData<MailTemplate[]>(TEMPLATES, (templates) => [
        ...(templates ?? []).filter(({ id }) => id !== saved.id),
        saved,
      ]),
  });
}

export function useRemoveTemplate() {
  const { client } = useMailClient();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => client.templates.remove(id),
    onSuccess: (_, removed) =>
      queryClient.setQueryData<MailTemplate[]>(TEMPLATES, (templates) => templates?.filter(({ id }) => id !== removed)),
  });
}

/** Wzór podpisu całej firmy albo `null`, gdy go nie ma. */
export const companySignatureQuery = (client: AvenClient) =>
  queryOptions({
    queryKey: ["company-signature"],
    queryFn: async () => (await client.companySignature.get()).content,
    staleTime: STALE_MS,
  });

export function useCompanySignature() {
  const { client } = useMailClient();
  return useQuery(companySignatureQuery(client));
}

/** Zapisuje podpis firmowy; pusty napis go usuwa. */
export function useSaveCompanySignature() {
  const { client } = useMailClient();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (content: string) => client.companySignature.set({ content }),
    onSuccess: ({ content }) => queryClient.setQueryData(companySignatureQuery(client).queryKey, content),
  });
}
