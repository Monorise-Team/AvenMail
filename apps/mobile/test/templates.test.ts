import { fieldHtml, fieldToken } from "@aven/client/display";
import { describe, expect, it } from "vitest";
import { companySignatureDraft, signatureDraft, signatureHtml, templateText } from "../src/templates";

type Me = NonNullable<Parameters<typeof companySignatureDraft>[1]>;

const jan = (jobTitle: string | null) =>
  ({
    account: { id: "k1", email: "jan@acme.test" },
    employee: { id: "e1", firstName: "Jan", lastName: "Kowalski", jobTitle },
    organization: { id: "o1", name: "Acme" },
    apps: { products: [], portal: false },
  }) as unknown as Me;

const COMPANY = `<p><strong>${fieldHtml("sender")}</strong></p><p>${fieldHtml("position")}, ${fieldHtml("company")}</p>`;

describe("szablony i podpis firmowy na telefonie", () => {
  it("szablon ma od razu moje dane, a o resztę AvenMail zapyta", () => {
    const template = { content: `<p>Dzień dobry, ${fieldHtml("recipient")}</p><p>${fieldHtml("sender")}</p>` };
    expect(templateText(template, jan(null))).toBe(`Dzień dobry, ${fieldToken("recipient")}\nJan Kowalski`);
    expect(templateText(template, null)).toContain(fieldToken("sender"));
  });

  it("pełny podpis firmowy zostaje z formatowaniem", () => {
    const signature = companySignatureDraft(COMPANY, jan("Handlowiec"));
    expect(signature.text).toBe("Jan Kowalski\nHandlowiec, Acme");
    expect(signatureHtml(signature)).toBe("<p><strong>Jan Kowalski</strong></p><p>Handlowiec, Acme</p>");
  });

  it("podpis z pustym polem trafia do pola, w którym da się go dokończyć", () => {
    const signature = companySignatureDraft(COMPANY, jan(null));
    expect(signature).toEqual({ text: `Jan Kowalski\n${fieldToken("position")}, Acme` });
  });

  it("zwykły podpis wraca do zapisu bez zmian, a pusty go usuwa", () => {
    const html = "<p>Jan Kowalski</p><p>Acme</p>";
    expect(signatureDraft(html)).toEqual({ text: "Jan Kowalski\nAcme" });
    expect(signatureHtml(signatureDraft(html))).toBe(html);
    expect(signatureHtml({ text: " \n" })).toBe("");
  });
});
