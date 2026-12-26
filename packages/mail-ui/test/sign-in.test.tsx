/** Ekran logowania w aplikacji na komputer. */
import { ApiError, type AvenClient } from "@aven/client";
import type { Me } from "@aven/contracts";
import { ThemeProvider } from "@monorise-team/ui";
import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { MailApp } from "../src/index.js";

const anna: Me = {
  account: { id: "acc-1", email: "anna@acme.test" },
  employee: { id: "emp-1", firstName: "Anna", lastName: "Nowak", fullName: "Anna Nowak", jobTitle: null },
  organization: { id: "org-1", name: "Acme" },
  capabilities: { hasProductAccess: false, readMail: false, sendMail: false, manageMailboxes: false },
  apps: { products: [], portal: false },
  support: null,
};

it("pokazuje komunikat po nieudanym logowaniu, a po udanym otwiera aplikację", async () => {
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  const signedOut = new ApiError(401, { code: "UNAUTHENTICATED", message: "Brak sesji", details: [] });
  const me = vi.fn<() => Promise<Me>>().mockRejectedValue(signedOut);
  const signIn = vi.fn<() => Promise<string | null>>().mockResolvedValueOnce("Brak połączenia z Monorise.");
  render(
    <ThemeProvider>
      <MailApp client={{ session: { me } } as unknown as AvenClient} platform="desktop" signIn={signIn} />
    </ThemeProvider>,
  );

  const button = await screen.findByRole("button", { name: "Zaloguj się kontem Monorise" });
  fireEvent.click(button);
  expect(await screen.findByText("Brak połączenia z Monorise.")).toBeInTheDocument();
  expect(button).toBeEnabled();

  signIn.mockResolvedValueOnce(null);
  me.mockResolvedValue(anna);
  fireEvent.click(button);
  expect(await screen.findByText("Anna Nowak · Acme")).toBeInTheDocument();
});
