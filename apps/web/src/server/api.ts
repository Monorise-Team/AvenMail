import "server-only";
import { CLIENT_VERSION_HEADER, type ApiErrorBody, type ErrorCode } from "@aven/contracts";
import { MailError } from "@aven/mail-engine";
import { AuthError, AuthUnavailableError, SupportModeError } from "@monorise-team/auth";
import { PermissionError } from "@monorise-team/permissions";
import {
  CoreApiError,
  CoreApiMissingTokenError,
  CoreApiProtocolError,
  CoreApiUnavailableError,
} from "@monorise-team/sdk";
import { NextResponse, type NextRequest } from "next/server";
import { ZodError } from "zod";
import { isUnsupportedMobileClient } from "./client-version";
import { config } from "./config";
import { CoreMachineTokenError } from "./core-machine";

/** Błąd API ze stałym kodem (standard API Monorise, ADR-0044). */
export class ApiFailure extends Error {
  constructor(
    readonly status: number,
    readonly code: ErrorCode,
    message: string,
    readonly details: ApiErrorBody["details"] = [],
  ) {
    super(message);
  }
}

const MAIL_STATUS: Partial<Record<ErrorCode, number>> = {
  MAIL_AUTH_FAILED: 422,
  MAIL_HOST_NOT_ALLOWED: 422,
  MAIL_REJECTED: 422,
  VALIDATION_FAILED: 422,
  PAYLOAD_TOO_LARGE: 413,
  NOT_FOUND: 404,
  CONFLICT: 409,
  MAIL_TIMEOUT: 504,
  MAIL_CONNECTION_FAILED: 502,
  UNSUBSCRIBE_FAILED: 502,
};

const requestId = () => `req_${crypto.randomUUID().replaceAll("-", "").slice(0, 16)}`;

function corsHeaders(request: NextRequest): Record<string, string> {
  const origin = request.headers.get("origin");
  return origin && config.allowedOrigins.includes(origin)
    ? { "Access-Control-Allow-Origin": origin, Vary: "Origin" }
    : {};
}

function respond(request: NextRequest, status: number, body: unknown, headers: Record<string, string> = {}) {
  const responseHeaders = { "Cache-Control": "no-store", ...corsHeaders(request), ...headers };
  if (status === 204) {
    return new NextResponse(null, { status: 204, headers: responseHeaders });
  }
  return NextResponse.json(body, { status, headers: responseHeaders });
}

/** Odpowiedź spoza koperty JSON (plik) z tymi samymi nagłówkami co reszta API. */
function respondWithFile(request: NextRequest, file: Response): NextResponse {
  const response = new NextResponse(file.body, file);
  const headers: Record<string, string> = {
    ...(response.headers.has("Cache-Control") ? {} : { "Cache-Control": "no-store" }),
    ...corsHeaders(request),
  };
  for (const [name, value] of Object.entries(headers)) {
    response.headers.set(name, value);
  }
  return response;
}

/** Odmowa logowania; w trybie wsparcia (ADR-0119) operator widzi jej powód. */
export function authFailure(error: AuthError): ApiFailure {
  if (error.code === "UNAUTHENTICATED") {
    return new ApiFailure(error.statusCode, error.code, "Zaloguj się kontem Monorise");
  }
  const message = error instanceof SupportModeError ? error.message : "Żądanie spoza AvenMail";
  return new ApiFailure(error.statusCode, error.code, message);
}

function toFailure(error: unknown): ApiFailure {
  if (error instanceof ApiFailure) return error;
  if (error instanceof ZodError) {
    return new ApiFailure(
      422,
      "VALIDATION_FAILED",
      "Niepoprawne dane",
      error.issues.map((issue) => ({ field: issue.path.join(".") || undefined, message: issue.message })),
    );
  }
  if (error instanceof MailError) return new ApiFailure(MAIL_STATUS[error.code] ?? 502, error.code, error.message);
  if (error instanceof AuthError) return authFailure(error);
  if (error instanceof AuthUnavailableError) {
    return new ApiFailure(503, "INTERNAL_ERROR", "Logowanie Monorise jest chwilowo niedostępne");
  }
  if (error instanceof PermissionError) {
    return new ApiFailure(403, "PERMISSION_DENIED", "Brak uprawnienia do tej operacji");
  }
  if (error instanceof CoreMachineTokenError) {
    return new ApiFailure(503, "INTERNAL_ERROR", "MonoriseCore jest chwilowo niedostępny");
  }
  if (error instanceof CoreApiMissingTokenError) {
    return new ApiFailure(401, "UNAUTHENTICATED", "Zaloguj się kontem Monorise");
  }
  if (error instanceof CoreApiError) {
    if (error.status === 401) {
      return new ApiFailure(401, "UNAUTHENTICATED", "Sesja w MonoriseCore wygasła lub konto jest nieaktywne");
    }
    if (error.status === 403) {
      return new ApiFailure(403, "PERMISSION_DENIED", "Brak uprawnień w MonoriseCore");
    }
    return new ApiFailure(503, "INTERNAL_ERROR", "MonoriseCore jest chwilowo niedostępny");
  }
  if (error instanceof CoreApiUnavailableError || error instanceof CoreApiProtocolError) {
    return new ApiFailure(503, "INTERNAL_ERROR", "MonoriseCore jest chwilowo niedostępny");
  }
  return new ApiFailure(500, "INTERNAL_ERROR", "Wewnętrzny błąd serwera");
}

export interface CookieJar {
  set: (
    name: string,
    value: string,
    options: { expires: Date; httpOnly: boolean; secure: boolean; sameSite: "lax" | "strict"; path: string },
  ) => void;
  delete: (name: string) => void;
}

export interface Context<P> {
  request: NextRequest;
  params: P;
  requestId: string;
  /** Ciasteczka odpowiedzi (np. sesja przeglądarki), dopisywane po wykonaniu trasy. */
  cookies: CookieJar;
}

/**
 * Obsługa trasy API: identyfikator żądania, odpowiedź `{ data, meta, error }` (albo `204` lub plik), zamiana błędów
 * na kody, ochrona przed CSRF dla ciasteczka sesji, blokada za starej aplikacji na telefon i nagłówki CORS dla
 * aplikacji na komputer.
 */
export function route<P = Record<string, never>>(
  fn: (context: Context<P>) => Promise<unknown>,
  { status = 200 }: { status?: number } = {},
) {
  return async (request: NextRequest, context: { params: Promise<P> }) => {
    const id = requestId();
    const pending: ((response: NextResponse) => void)[] = [];
    const cookies: CookieJar = {
      set: (name, value, options) => pending.push((response) => response.cookies.set(name, value, options)),
      delete: (name) => pending.push((response) => response.cookies.delete(name)),
    };
    try {
      assertSameOrigin(request);
      assertClientVersion(request);
      const data = await fn({ request, params: await context.params, requestId: id, cookies });
      const response =
        data instanceof Response
          ? respondWithFile(request, data)
          : status === 204
            ? respond(request, 204, null)
            : respond(request, status, { data: data ?? null, meta: { requestId: id }, error: null });
      for (const apply of pending) apply(response);
      return response;
    } catch (error) {
      const failure = toFailure(error);
      if (failure.status >= 500) {
        // Na produkcji bez treści maili i haseł: tylko kod, trasa i identyfikator żądania. Lokalnie pełny
        // błąd, żeby dało się go naprawić (dane lokalne są testowe).
        console.error(
          `[${id}] ${request.method} ${request.nextUrl.pathname}: ${failure.code}`,
          process.env.NODE_ENV === "production" ? (error instanceof Error ? error.name : "") : error,
        );
      }
      return respond(request, failure.status, {
        data: null,
        meta: { requestId: id },
        error: { code: failure.code, message: failure.message, details: failure.details },
      });
    }
  };
}

/**
 * Zmiany wysłane z ciasteczkiem sesji muszą pochodzić z tej samej strony (CSRF). Aplikacje z tokenem
 * w nagłówku Authorization nie wysyłają ciasteczek, więc ich to nie dotyczy.
 */
function assertSameOrigin(request: NextRequest) {
  if (["GET", "HEAD", "OPTIONS"].includes(request.method)) return;
  if (request.headers.get("authorization")) return;
  const origin = request.headers.get("origin");
  const host = request.headers.get("host");
  if (!origin || !host || new URL(origin).host !== host) {
    throw new ApiFailure(403, "PERMISSION_DENIED", "Żądanie spoza strony AvenMail");
  }
}

/** Aplikacja na telefon w wersji z luką nie dostaje danych, dopóki się jej nie zaktualizuje. */
function assertClientVersion(request: NextRequest) {
  if (isUnsupportedMobileClient(request.headers.get(CLIENT_VERSION_HEADER), config.mobileMinVersion)) {
    throw new ApiFailure(426, "CLIENT_VERSION_UNSUPPORTED", "Zaktualizuj aplikację AvenMail, aby dalej korzystać");
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Identyfikator z adresu: inny niż UUID to po prostu brak takiego wiersza, a nie błąd bazy. */
export function assertId(id: string, notFoundMessage: string): void {
  if (!UUID.test(id)) throw new ApiFailure(404, "NOT_FOUND", notFoundMessage);
}

export async function readJson(request: NextRequest): Promise<unknown> {
  if (!request.headers.get("content-type")?.includes("application/json")) {
    throw new ApiFailure(422, "VALIDATION_FAILED", "Oczekiwano JSON (Content-Type: application/json)");
  }
  try {
    return await request.json();
  } catch {
    throw new ApiFailure(422, "VALIDATION_FAILED", "Niepoprawny JSON");
  }
}
