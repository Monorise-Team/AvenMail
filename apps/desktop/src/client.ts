import { ApiError, createClient, profileFromCore, type AvenClient, type Me } from "@aven/client";
import { CoreApiError, CoreApiProtocolError, createCoreClient } from "@monorise-team/sdk";
import { API, CORE_API, coreFetch, session } from "./session";

const api = createClient({ baseUrl: API, getToken: () => session.accessToken() });

const core = createCoreClient({
  baseUrl: CORE_API,
  getAccessToken: () => session.accessToken(CORE_API),
  fetch: coreFetch,
});

const signedOut = () => new ApiError(401, { code: "UNAUTHENTICATED", message: "Brak sesji", details: [] });

/**
 * Profil osoby. Trasa `GET /api/v1/me` jest tylko dla przeglądarki, więc aplikacja czyta osobę i firmę wprost
 * z Core API, a z serwera AvenMail same możliwości.
 */
async function readProfile(): Promise<Me> {
  if (!(await session.isSignedIn())) throw signedOut();
  try {
    const [person, capabilities] = await Promise.all([core.getMe(), api.session.capabilities()]);
    return { ...profileFromCore(person), capabilities };
  } catch (error) {
    if (error instanceof ApiError) throw error;
    // Core mógł zakończyć sesję przy odświeżaniu tokenu
    if (!(await session.isSignedIn())) throw signedOut();
    const status = error instanceof CoreApiError || error instanceof CoreApiProtocolError ? error.status : 0;
    if (status === 401) throw signedOut();
    throw new ApiError(status, { code: "INTERNAL_ERROR", message: "Core API nie zwrócił profilu", details: [] });
  }
}

export const client: AvenClient = { ...api, session: { ...api.session, me: readProfile } };
