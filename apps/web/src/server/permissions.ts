import "server-only";
import { AVENMAIL_PERMISSIONS, type AvenmailPermissionKey, type Capabilities } from "@aven/contracts";
import { isActorRemoved, type Actor, type Tx } from "@aven/db";
import {
  can,
  createPermissionCache,
  scopeOf,
  type AccessScope,
  type PermissionCacheFilter,
  type PermissionSnapshot,
} from "@monorise-team/permissions";
import { ApiFailure } from "./api";
import type { Caller } from "./auth";
import { getMachineCoreClient } from "./core";

/**
 * Komunikat zwracany, gdy produkt `avenmail` nie znajduje się w `snapshot.products` (brak dostępu firmy
 * albo brak włączonego AvenMail na koncie; z samej migawki nie da się tych sytuacji rozróżnić).
 */
export const PRODUCT_ACCESS_REQUIRED_MESSAGE =
  "AvenMail nie jest włączony dla Twojego konta. Poproś Ownera firmy o dostęp.";

export const PERMISSION_DENIED_MESSAGE = "Brak uprawnienia do tej operacji";

export const COMPANY_TEMPLATES_DENIED_MESSAGE =
  "Szablony firmowe i podpis firmowy zmienia osoba z uprawnieniem w zakresie całej firmy";

type PermissionCache = ReturnType<typeof createPermissionCache>;

/**
 * Jedna pamięć na proces. Next.js wczytuje `instrumentation.ts` (pobieranie zdarzeń z Core) i trasy API
 * jako osobne kopie modułów, więc zwykła zmienna modułu dałaby dwie różne pamięci: zdarzenie czyściłoby
 * nie tę, z której korzystają trasy.
 */
const processGlobal = globalThis as typeof globalThis & { __avenmailPermissionCache?: PermissionCache };
const permissionCache = (processGlobal.__avenmailPermissionCache ??= createPermissionCache({
  load: ({ organizationId, accountId }) =>
    getMachineCoreClient().getProductPermissionSnapshot({
      path: { productKey: AVENMAIL_PERMISSIONS.product },
      query: { organizationId, accountId },
    }),
}));

/**
 * Pobiera migawkę uprawnień z pamięci podręcznej (5 min, odświeżana od razu przy wyższym `authz_rev`).
 * `organizationId`, `accountId` i `authzRevision` pochodzą wyłącznie ze zweryfikowanego tokenu/sesji.
 */
export function getPermissionSnapshot(caller: Caller): Promise<PermissionSnapshot> {
  return permissionCache.get({
    organizationId: caller.organizationId,
    accountId: caller.accountId,
    authzRevision: caller.context.authzRevision,
  });
}

/** Czyści pamięć podręczną migawek uprawnień (np. w testach lub po zdarzeniu zmiany uprawnień). */
export function invalidatePermissionCache(filter?: PermissionCacheFilter): void {
  permissionCache.invalidate(filter);
}

export function assertProductAccess(snapshot: PermissionSnapshot): void {
  if (!snapshot.products.includes(AVENMAIL_PERMISSIONS.product)) {
    throw new ApiFailure(403, "PRODUCT_ACCESS_REQUIRED", PRODUCT_ACCESS_REQUIRED_MESSAGE);
  }
}

/** Szablony firmowe widzi cała firma, więc uprawnienie nadane tylko w jednym dziale nie wystarcza (ADR-0129). */
const canManageTemplates = (snapshot: PermissionSnapshot): boolean =>
  scopeOf(snapshot, AVENMAIL_PERMISSIONS.keys["templates.manage"]).type === "ORGANIZATION";

/**
 * Wylicza możliwości widoczne w interfejsie AvenMail na podstawie migawki uprawnień z Core.
 */
export function capabilitiesFromSnapshot(snapshot: PermissionSnapshot): Capabilities {
  return {
    hasProductAccess: snapshot.products.includes(AVENMAIL_PERMISSIONS.product),
    readMail: can(snapshot, AVENMAIL_PERMISSIONS.keys["mail.read"]),
    sendMail: can(snapshot, AVENMAIL_PERMISSIONS.keys["mail.send"]),
    manageMailboxes: can(snapshot, AVENMAIL_PERMISSIONS.keys["mailboxes.manage"]),
    manageTemplates: canManageTemplates(snapshot),
  };
}

/** Zwraca możliwości zalogowanej osoby dla trasy `GET /api/v1/me`. */
export async function getUserCapabilities(caller: Caller): Promise<Capabilities> {
  const snapshot = await getPermissionSnapshot(caller);
  return capabilitiesFromSnapshot(snapshot);
}

/**
 * Jedyny punkt sprawdzania uprawnień po stronie serwera AvenMail (ADR-0036).
 * Sprawdza obecność produktu `avenmail` w migawce (`403 PRODUCT_ACCESS_REQUIRED`)
 * oraz wskazane uprawnienie (`403 PERMISSION_DENIED`).
 */
export async function assertPermission(caller: Caller, permission: AvenmailPermissionKey): Promise<PermissionSnapshot> {
  const snapshot = await getPermissionSnapshot(caller);
  assertProductAccess(snapshot);
  if (!can(snapshot, permission)) {
    throw new ApiFailure(403, "PERMISSION_DENIED", PERMISSION_DENIED_MESSAGE);
  }
  return snapshot;
}

/**
 * Zwraca efektywny zakres uprawnienia (`ORGANIZATION` albo `LIMITED`: `unitIds` / `resourceIds`).
 * Brak produktu daje `403 PRODUCT_ACCESS_REQUIRED`, a zakres `NONE` daje `403 PERMISSION_DENIED`.
 */
export async function assertPermissionScope(
  caller: Caller,
  permission: AvenmailPermissionKey,
): Promise<Exclude<AccessScope, { type: "NONE" }>> {
  const snapshot = await getPermissionSnapshot(caller);
  assertProductAccess(snapshot);
  const scope = scopeOf(snapshot, permission);
  if (scope.type === "NONE") {
    throw new ApiFailure(403, "PERMISSION_DENIED", PERMISSION_DENIED_MESSAGE);
  }
  return scope;
}

/** Odczyt szablonów i podpisu firmowego: osoba, która pisze wiadomości albo dba o szablony firmy. */
export async function assertTemplatesRead(caller: Caller): Promise<void> {
  const snapshot = await getPermissionSnapshot(caller);
  assertProductAccess(snapshot);
  if (!can(snapshot, AVENMAIL_PERMISSIONS.keys["mail.send"]) && !canManageTemplates(snapshot)) {
    throw new ApiFailure(403, "PERMISSION_DENIED", PERMISSION_DENIED_MESSAGE);
  }
}

/** Zmiana szablonów firmowych i podpisu firmowego; dopiero po niej wolno otworzyć `withCompanyWrite`. */
export async function assertCompanyTemplates(caller: Caller): Promise<void> {
  const snapshot = await getPermissionSnapshot(caller);
  assertProductAccess(snapshot);
  if (!canManageTemplates(snapshot)) {
    throw new ApiFailure(403, "PERMISSION_DENIED", COMPANY_TEMPLATES_DENIED_MESSAGE);
  }
}

/** Zwraca `true`, jeśli konto ma co najmniej jedno aktywne uprawnienie AvenMail (albo jest Ownerem). */
export function hasAnyAvenmailPermission(snapshot: PermissionSnapshot): boolean {
  return (
    can(snapshot, AVENMAIL_PERMISSIONS.keys["mail.read"]) ||
    can(snapshot, AVENMAIL_PERMISSIONS.keys["mail.send"]) ||
    can(snapshot, AVENMAIL_PERMISSIONS.keys["mailboxes.manage"]) ||
    canManageTemplates(snapshot)
  );
}

/**
 * Zapis nowych danych osoby: jej dane albo dane firmy mogły zniknąć już po sprawdzeniu uprawnienia (K-26). Blokada
 * trwa do końca transakcji, więc usuwanie poczeka na ten zapis.
 */
export async function assertActorActive(tx: Tx, actor: Actor): Promise<void> {
  if (await isActorRemoved(tx, actor)) {
    throw new ApiFailure(403, "PRODUCT_ACCESS_REQUIRED", PRODUCT_ACCESS_REQUIRED_MESSAGE);
  }
}

/**
 * Wymaga dostępu do produktu (`403 PRODUCT_ACCESS_REQUIRED`) i co najmniej jednego uprawnienia AvenMail
 * (`403 PERMISSION_DENIED`), zanim trasa odwoła się do bazy danych lub serwera poczty (ADR-0046).
 */
export async function requireAuthorizedSnapshot(caller: Caller): Promise<PermissionSnapshot> {
  const snapshot = await getPermissionSnapshot(caller);
  assertProductAccess(snapshot);
  if (!hasAnyAvenmailPermission(snapshot)) {
    throw new ApiFailure(403, "PERMISSION_DENIED", PERMISSION_DENIED_MESSAGE);
  }
  return snapshot;
}
