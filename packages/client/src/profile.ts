import type { Me } from "@aven/contracts";

/** Pola odpowiedzi `GET /core/v1/me` z MonoriseCore, z których powstaje profil AvenMail. */
export interface CoreProfile {
  readonly account: { readonly id: string; readonly email: string };
  readonly employee: {
    readonly id: string;
    readonly firstName: string;
    readonly lastName: string;
    readonly jobTitle: string | null;
  };
  readonly organization: { readonly id: string; readonly name: string };
  readonly apps: { readonly products: readonly string[]; readonly portal: boolean };
}

/** Osoba z firmy i jej aplikacje; w przeglądarce składa to serwer AvenMail, a na komputerze aplikacja. */
export function profileFromCore({ account, employee, organization, apps }: CoreProfile): Omit<Me, "capabilities"> {
  return {
    account: { id: account.id, email: account.email },
    employee: {
      id: employee.id,
      firstName: employee.firstName,
      lastName: employee.lastName,
      fullName: `${employee.firstName} ${employee.lastName}`.trim() || account.email,
      jobTitle: employee.jobTitle,
    },
    organization: { id: organization.id, name: organization.name },
    apps: { products: [...apps.products], portal: apps.portal },
    support: null,
  };
}
