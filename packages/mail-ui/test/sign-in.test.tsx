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
  capabilities: {
    hasProductAccess: false,
    readMail: false,
    sendMail: false,
    manageMailboxes: false,
    manageTemplates: false,
  },
  apps: { products: [], portal: false },
  support: null,
};

it("pokazuje komunikat po nieudanym logowaniu, daje je anulować, a po udanym otwiera aplikację", async () => {
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  const signedOut = new ApiError(401, { code: "UNAUTHENTICATED", message: "Brak sesji", details: [] });
  const me = vi.fn<() => Promise<Me>>().mockRejectedValue(signedOut);
  const signIn = vi
    .fn<(cancelled: AbortSignal) => Promise<string | null>>()
    .mockResolvedValueOnce("Brak połączenia z Monorise.");
  render(
    <ThemeProvider>
      <MailApp client={{ session: { me } } as unknown as AvenClient} platform="desktop" signIn={signIn} />
    </ThemeProvider>,
  );

  const start = async () => fireEvent.click(await screen.findByRole("button", { name: "Zaloguj się kontem Monorise" }));
  await start();
  expect(await screen.findByText("Brak połączenia z Monorise.")).toBeInTheDocument();

  // Osoba zamknęła kartę w przeglądarce, więc anuluje i próbuje jeszcze raz
  signIn.mockImplementationOnce(
    (cancelled) => new Promise((resolve) => cancelled.addEventListener("abort", () => resolve(null))),
  );
  await start();
  expect(screen.queryByText("Brak połączenia z Monorise.")).not.toBeInTheDocument();
  fireEvent.click(await screen.findByRole("button", { name: "Anuluj" }));

  signIn.mockImplementationOnce(() => {
    me.mockResolvedValue(anna);
    return Promise.resolve(null);
  });
  await start();
  expect(await screen.findByText("Anna Nowak · Acme")).toBeInTheDocument();
});
