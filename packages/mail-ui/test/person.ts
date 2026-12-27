import type { Me } from "@aven/contracts";

/** Dane osoby, które szablony i podpis firmowy wpisują w treść. */
export const EWA: Pick<Me, "employee" | "organization"> = {
  employee: { id: "emp-1", firstName: "Ewa", lastName: "Lis", fullName: "Ewa Lis", jobTitle: "Księgowa" },
  organization: { id: "org-1", name: "Acme" },
};
