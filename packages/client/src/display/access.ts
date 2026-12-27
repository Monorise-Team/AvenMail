import type { Capabilities } from "@aven/contracts";

export const DEFAULT_NO_ACCESS_MESSAGE = "AvenMail nie jest włączony dla Twojego konta. Poproś Ownera firmy o dostęp.";

export const DEFAULT_NO_ROLE_MESSAGE =
  "Twoje konto nie ma jeszcze przypisanej roli w AvenMail. Poproś administratora firmy o nadanie dostępu.";

/**
 * Zwraca komunikat blokady, gdy konto nie ma dostępu do produktu ani żadnego uprawnienia w AvenMail.
 * Zwraca `null`, gdy osoba może korzystać z aplikacji.
 */
export function resolveAccessDenialMessage(capabilities: Capabilities): string | null {
  if (!capabilities.hasProductAccess) {
    return DEFAULT_NO_ACCESS_MESSAGE;
  }
  const hasAnyPermission =
    capabilities.readMail || capabilities.sendMail || capabilities.manageMailboxes || capabilities.manageTemplates;
  if (!hasAnyPermission) {
    return DEFAULT_NO_ROLE_MESSAGE;
  }
  return null;
}

export function canReadMail(capabilities: Capabilities): boolean {
  return capabilities.hasProductAccess && capabilities.readMail;
}

export function canSendMail(capabilities: Capabilities): boolean {
  return capabilities.hasProductAccess && capabilities.sendMail;
}

export function canManageMailboxes(capabilities: Capabilities): boolean {
  return capabilities.hasProductAccess && capabilities.manageMailboxes;
}

/** Szablony firmowe i podpis firmowy (ADR-0129). */
export function canManageTemplates(capabilities: Capabilities): boolean {
  return capabilities.hasProductAccess && capabilities.manageTemplates;
}
