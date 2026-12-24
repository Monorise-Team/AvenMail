import { ApiError, createClient } from "@aven/client";
import { errorMessage, NO_CONNECTION_MESSAGE } from "@aven/client/display";
import { createCoreClient, type Me as CoreMe } from "@monorise-team/sdk";
import { API_URL, APP_VERSION, CORE_API, session } from "./session";

export const client = createClient({
  baseUrl: API_URL,
  getToken: () => session.accessToken(),
  mobileVersion: APP_VERSION,
});

/** Dane osoby i firmy czytamy wprost z Core, bo telefon ma do niego osobny token. */
export const coreClient = createCoreClient({
  baseUrl: CORE_API,
  getAccessToken: () => session.accessToken(CORE_API),
});

export const isUpdateRequired = (error: unknown): boolean =>
  error instanceof ApiError && error.code === "CLIENT_VERSION_UNSUPPORTED";

/** Komunikat dla osoby. Błąd spoza API to na telefonie nieudane odświeżenie tokenu, czyli brak sieci. */
export const describeError = (error: unknown): string =>
  error instanceof ApiError ? errorMessage(error) : NO_CONNECTION_MESSAGE;

/** Imię i nazwisko z kartoteki, a bez nich adres konta. */
export const fullName = ({ employee, account }: CoreMe): string =>
  `${employee.firstName} ${employee.lastName}`.trim() || account.email;

/** Osoba i firma w jednym wierszu, np. „Jan Kowalski · Acme”. */
export const personLine = (me: CoreMe): string => `${fullName(me)} · ${me.organization.name}`;
