import { definePermissions, type PermissionKeyOf } from "@monorise-team/permissions";

/**
 * Uprawnienia AvenMail deklarowane w kodzie produktu (ADR-0036).
 * Manifest i gotowe role są rejestrowane w MonoriseCore poleceniem `pnpm permissions:register`.
 *
 * `support: true` dostaje operator Monorise, gdy Owner zgodzi się na dostęp serwisowy (ADR-0119). Uprawnienia do
 * wiadomości i skrzynek nigdy go nie mają, bo pokazałyby treść maili albo pozwoliły coś zmienić.
 */
export const AVENMAIL_PERMISSIONS = definePermissions("avenmail", {
  "mail.read": "Odczyt folderów, wiadomości i zmiana ich stanu w podłączonych skrzynkach",
  "mail.send": "Wysyłanie, odpowiadanie i przekazywanie wiadomości e-mail",
  "mailboxes.manage": "Dodawanie, testowanie i usuwanie skrzynek pocztowych",
  "templates.manage": "Zmienianie szablonów firmowych i podpisu firmowego (tylko w zakresie całej firmy)",
  "mailboxes.read": {
    description:
      "Podgląd ustawień skrzynek firmy w trybie wsparcia Monorise, bez haseł i wiadomości. W zwykłej pracy niczego nie zmienia",
    support: true,
  },
});

export const AVENMAIL_PERMISSION_MANIFEST = AVENMAIL_PERMISSIONS.manifest;

export type AvenmailPermissionKey = PermissionKeyOf<typeof AVENMAIL_PERMISSIONS>;

export interface AvenmailRoleTemplate {
  readonly key: `avenmail.${string}`;
  readonly name: string;
  readonly description: string;
  readonly permissions: readonly [AvenmailPermissionKey, ...AvenmailPermissionKey[]];
}

/**
 * Gotowe role (szablony) AvenMail wysyłane do MonoriseCore zaraz po manifeście uprawnień (ADR-0033, ADR-0036).
 */
export const AVENMAIL_ROLE_TEMPLATES = [
  {
    key: "avenmail.user",
    name: "Użytkownik AvenMail",
    description: "Odczytuje i wysyła wiadomości w podłączonych skrzynkach pocztowych",
    permissions: [AVENMAIL_PERMISSIONS.keys["mail.read"], AVENMAIL_PERMISSIONS.keys["mail.send"]],
  },
  {
    key: "avenmail.admin",
    name: "Administrator AvenMail",
    description: "Zarządza skrzynkami, szablonami firmowymi i podpisem firmowym oraz odczytuje i wysyła wiadomości",
    permissions: [
      AVENMAIL_PERMISSIONS.keys["mail.read"],
      AVENMAIL_PERMISSIONS.keys["mail.send"],
      AVENMAIL_PERMISSIONS.keys["mailboxes.manage"],
      AVENMAIL_PERMISSIONS.keys["templates.manage"],
    ],
  },
] as const satisfies readonly AvenmailRoleTemplate[];
