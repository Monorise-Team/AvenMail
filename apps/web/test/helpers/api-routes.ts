/** Wszystkie trasy `/api/v1/*` w testach: jeden spis dla kontraktu produktu i trybu wsparcia. */
import { NextRequest } from "next/server";
import * as accountById from "@/app/api/v1/accounts/[id]/route";
import * as accountContacts from "@/app/api/v1/accounts/[id]/contacts/route";
import * as accountDrafts from "@/app/api/v1/accounts/[id]/drafts/route";
import * as accountDraftByUid from "@/app/api/v1/accounts/[id]/drafts/[uid]/route";
import * as accountFolders from "@/app/api/v1/accounts/[id]/folders/route";
import * as accountFolderMessages from "@/app/api/v1/accounts/[id]/folders/messages/route";
import * as accountFiles from "@/app/api/v1/accounts/[id]/attachments/route";
import * as accountNewsletters from "@/app/api/v1/accounts/[id]/newsletters/route";
import * as accountMessages from "@/app/api/v1/accounts/[id]/messages/route";
import * as accountMessagesBatch from "@/app/api/v1/accounts/[id]/messages/batch/route";
import * as accountMessagesSearch from "@/app/api/v1/accounts/[id]/messages/search/route";
import * as accountMessageByUid from "@/app/api/v1/accounts/[id]/messages/[uid]/route";
import * as accountMessageDetails from "@/app/api/v1/accounts/[id]/messages/[uid]/details/route";
import * as accountMessageInvitation from "@/app/api/v1/accounts/[id]/messages/[uid]/invitation/route";
import * as accountMessageSource from "@/app/api/v1/accounts/[id]/messages/[uid]/source/route";
import * as accountMessageThread from "@/app/api/v1/accounts/[id]/messages/[uid]/thread/route";
import * as accountAttachment from "@/app/api/v1/accounts/[id]/messages/[uid]/attachments/[attachmentId]/route";
import * as accountMessageMove from "@/app/api/v1/accounts/[id]/messages/[uid]/move/route";
import * as accountMessageUnsubscribe from "@/app/api/v1/accounts/[id]/messages/[uid]/unsubscribe/route";
import * as accountSend from "@/app/api/v1/accounts/[id]/send/route";
import * as accounts from "@/app/api/v1/accounts/route";
import * as accountsTest from "@/app/api/v1/accounts/test/route";
import * as companySignature from "@/app/api/v1/company-signature/route";
import * as health from "@/app/api/v1/health/route";
import * as meCapabilities from "@/app/api/v1/me/capabilities/route";
import * as me from "@/app/api/v1/me/route";
import * as supportMailboxes from "@/app/api/v1/support/mailboxes/route";
import * as templates from "@/app/api/v1/templates/route";
import * as templateById from "@/app/api/v1/templates/[id]/route";
import * as trustedSenders from "@/app/api/v1/trusted-senders/route";
import * as trustedSenderById from "@/app/api/v1/trusted-senders/[id]/route";

type AnyNextRouteHandler = (
  request: NextRequest,
  context: { params: Promise<Record<string, string>> },
) => Promise<Response>;

interface RoutePatternEntry {
  method: string;
  template: string;
  handler: AnyNextRouteHandler;
  regex: RegExp;
  paramNames: string[];
}

function compileTemplate(template: string): { regex: RegExp; paramNames: string[] } {
  const paramNames: string[] = [];
  const escaped = template.replace(/\{([^}]+)\}/g, (_match, name: string) => {
    paramNames.push(name);
    return "([^/]+)";
  });
  return { regex: new RegExp(`^${escaped}$`), paramNames };
}

function adapt<P>(
  fn: (request: NextRequest, context: { params: Promise<P> }) => Promise<Response>,
): AnyNextRouteHandler {
  return (request, context) => fn(request, context as unknown as { params: Promise<P> });
}

export const ROUTE_HANDLERS: Readonly<Record<string, AnyNextRouteHandler>> = {
  "GET /api/v1/health": adapt(health.GET),
  "GET /api/v1/me": adapt(me.GET),
  "GET /api/v1/me/capabilities": adapt(meCapabilities.GET),
  "GET /api/v1/support/mailboxes": adapt(supportMailboxes.GET),
  "GET /api/v1/templates": adapt(templates.GET),
  "POST /api/v1/templates": adapt(templates.POST),
  "PATCH /api/v1/templates/{id}": adapt(templateById.PATCH),
  "DELETE /api/v1/templates/{id}": adapt(templateById.DELETE),
  "GET /api/v1/company-signature": adapt(companySignature.GET),
  "PUT /api/v1/company-signature": adapt(companySignature.PUT),
  "GET /api/v1/trusted-senders": adapt(trustedSenders.GET),
  "POST /api/v1/trusted-senders": adapt(trustedSenders.POST),
  "DELETE /api/v1/trusted-senders": adapt(trustedSenders.DELETE),
  "DELETE /api/v1/trusted-senders/{id}": adapt(trustedSenderById.DELETE),
  "GET /api/v1/accounts": adapt(accounts.GET),
  "POST /api/v1/accounts": adapt(accounts.POST),
  "POST /api/v1/accounts/test": adapt(accountsTest.POST),
  "PATCH /api/v1/accounts/{id}": adapt(accountById.PATCH),
  "DELETE /api/v1/accounts/{id}": adapt(accountById.DELETE),
  "GET /api/v1/accounts/{id}/contacts": adapt(accountContacts.GET),
  "GET /api/v1/accounts/{id}/folders": adapt(accountFolders.GET),
  "POST /api/v1/accounts/{id}/folders": adapt(accountFolders.POST),
  "PATCH /api/v1/accounts/{id}/folders": adapt(accountFolders.PATCH),
  "DELETE /api/v1/accounts/{id}/folders": adapt(accountFolders.DELETE),
  "POST /api/v1/accounts/{id}/folders/messages": adapt(accountFolderMessages.POST),
  "GET /api/v1/accounts/{id}/attachments": adapt(accountFiles.GET),
  "GET /api/v1/accounts/{id}/newsletters": adapt(accountNewsletters.GET),
  "GET /api/v1/accounts/{id}/messages": adapt(accountMessages.GET),
  "POST /api/v1/accounts/{id}/messages/search": adapt(accountMessagesSearch.POST),
  "POST /api/v1/accounts/{id}/messages/batch": adapt(accountMessagesBatch.POST),
  "GET /api/v1/accounts/{id}/messages/{uid}": adapt(accountMessageByUid.GET),
  "PATCH /api/v1/accounts/{id}/messages/{uid}": adapt(accountMessageByUid.PATCH),
  "DELETE /api/v1/accounts/{id}/messages/{uid}": adapt(accountMessageByUid.DELETE),
  "GET /api/v1/accounts/{id}/messages/{uid}/details": adapt(accountMessageDetails.GET),
  "GET /api/v1/accounts/{id}/messages/{uid}/source": adapt(accountMessageSource.GET),
  "GET /api/v1/accounts/{id}/messages/{uid}/thread": adapt(accountMessageThread.GET),
  "GET /api/v1/accounts/{id}/messages/{uid}/attachments/{attachmentId}": adapt(accountAttachment.GET),
  "POST /api/v1/accounts/{id}/messages/{uid}/move": adapt(accountMessageMove.POST),
  "POST /api/v1/accounts/{id}/messages/{uid}/unsubscribe": adapt(accountMessageUnsubscribe.POST),
  "POST /api/v1/accounts/{id}/messages/{uid}/invitation": adapt(accountMessageInvitation.POST),
  "POST /api/v1/accounts/{id}/drafts": adapt(accountDrafts.POST),
  "DELETE /api/v1/accounts/{id}/drafts/{uid}": adapt(accountDraftByUid.DELETE),
  "POST /api/v1/accounts/{id}/send": adapt(accountSend.POST),
};

const dynamicCount = (key: string) => (key.match(/\{/g) ?? []).length;

const COMPILED_ROUTES: RoutePatternEntry[] = Object.entries(ROUTE_HANDLERS)
  .sort(([a], [b]) => dynamicCount(a) - dynamicCount(b))
  .map(([key, handler]) => {
    const [method, template] = key.split(" ") as [string, string];
    const { regex, paramNames } = compileTemplate(template);
    return { method, template, handler, regex, paramNames };
  });

/** Kieruje żądanie do prawdziwej trasy Next.js, tak jak zrobiłby to serwer. */
export async function dispatchNextRoute(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const method = request.method.toUpperCase();
  for (const entry of COMPILED_ROUTES) {
    if (entry.method !== method) continue;
    const match = entry.regex.exec(url.pathname);
    if (!match) continue;
    const params: Record<string, string> = {};
    for (let i = 0; i < entry.paramNames.length; i++) {
      params[entry.paramNames[i]!] = decodeURIComponent(match[i + 1]!);
    }
    const body = method === "GET" || method === "HEAD" ? undefined : await request.text();
    const nextRequest = new NextRequest(request.url, {
      method,
      headers: request.headers,
      ...(body !== undefined && body.length > 0 ? { body } : {}),
    });
    return entry.handler(nextRequest, { params: Promise.resolve(params) });
  }

  return new Response(
    JSON.stringify({
      data: null,
      meta: { requestId: "req_dispatch_404" },
      error: { code: "NOT_FOUND", message: `Nieznana trasa API: ${method} ${url.pathname}`, details: [] },
    }),
    { status: 404, headers: { "content-type": "application/json" } },
  );
}
