import { createAppearanceStore } from "@monorise-team/mobile";
import {
  LoadingCard,
  MobileThemeProvider,
  NoticeCard,
  Screen,
  SignInCard,
  type MobileAppearance,
} from "@monorise-team/mobile/ui";
import { productThemes } from "@monorise-team/tokens";
import * as SecureStore from "expo-secure-store";
import { useCallback, useEffect, useState } from "react";
import { client, isUpdateRequired } from "./api";
import { createPreferencesStore, type MailPreferences } from "./preferences";
import { scanQrCode, session } from "./session";
import { SignedIn } from "./SignedIn";

const appearanceStore = createAppearanceStore("avenmail.appearance", { theme: productThemes.avenmail, mode: "system" });
const preferencesStore = createPreferencesStore("avenmail.preferences", SecureStore);

const signOut = () => session.signOut();

/** AvenMail na telefonie: logowanie kontem Monorise i poczta w wyglądzie wersji z przeglądarki i komputera. */
export function App() {
  const [appearance, setAppearance] = useState(() => appearanceStore.read());
  const [preferences, setPreferences] = useState(() => preferencesStore.read());
  const [signedIn, setSignedIn] = useState<boolean | undefined>(undefined);
  const [updateRequired, setUpdateRequired] = useState(false);
  const requireUpdate = useCallback(() => setUpdateRequired(true), []);
  const changeAppearance = useCallback((next: MobileAppearance) => {
    setAppearance(next);
    appearanceStore.write(next);
  }, []);
  const changePreferences = useCallback((change: Partial<MailPreferences>) => {
    setPreferences((current) => {
      const next = { ...current, ...change };
      if (
        next.groupThreads === current.groupThreads &&
        next.undoSeconds === current.undoSeconds &&
        next.listGrouping === current.listGrouping &&
        next.starredFirst === current.starredFirst &&
        next.allMailboxes === current.allMailboxes &&
        next.filesLayout === current.filesLayout
      ) {
        return current;
      }
      preferencesStore.write(next);
      return next;
    });
  }, []);

  useEffect(() => {
    void session.isSignedIn().then(setSignedIn);
    // Wersję z luką zatrzymujemy jeszcze przed logowaniem; brak sieci niczego tu nie zmienia
    client.health().catch((error: unknown) => {
      if (isUpdateRequired(error)) requireUpdate();
    });
    return session.subscribe(setSignedIn);
  }, [requireUpdate]);

  return (
    <MobileThemeProvider theme={appearance.theme} mode={appearance.mode}>
      {signedIn && !updateRequired ? (
        <SignedIn
          appearance={appearance}
          onAppearanceChange={changeAppearance}
          preferences={preferences}
          onPreferencesChange={changePreferences}
          onSignOut={signOut}
          onUpdateRequired={requireUpdate}
        />
      ) : (
        <Screen>
          {updateRequired ? (
            <NoticeCard
              product="avenmail"
              heading="Zaktualizuj, aby dalej korzystać"
              tone="warning"
              message="Ta wersja aplikacji nie jest już bezpieczna. Pobierz nową z App Store albo Google Play."
            />
          ) : signedIn === undefined ? (
            <LoadingCard product="avenmail" />
          ) : (
            <SignInCard
              product="avenmail"
              description="Poczta korzysta z konta Monorise, tego samego co w innych aplikacjach Monorise. Po zalogowaniu zobaczysz swoje podłączone skrzynki."
              onSignIn={(options) => session.signIn(options)}
              onScanQrCode={scanQrCode}
            />
          )}
        </Screen>
      )}
    </MobileThemeProvider>
  );
}
