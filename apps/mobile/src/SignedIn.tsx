import { ApiError } from "@aven/client";
import { canReadMail, resolveAccessDenialMessage } from "@aven/client/display";
import {
  LoadingCard,
  NoticeCard,
  Screen,
  ToastProvider,
  useMobileTheme,
  type MobileAppearance,
} from "@monorise-team/mobile/ui";
import { DarkTheme, DefaultTheme, NavigationContainer, useNavigationContainerRef } from "@react-navigation/native";
import { createNativeStackNavigator } from "@react-navigation/native-stack";
import {
  focusManager,
  MutationCache,
  QueryCache,
  QueryClient,
  QueryClientProvider,
  useQuery,
} from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useState } from "react";
import { AppState as PhoneState, Platform } from "react-native";
import { client, coreClient, describeError, isUpdateRequired, personLine } from "./api";
import { AppStateContext, type AppState } from "./app-state";
import { clearFiles } from "./files";
import type { RootStackParams } from "./navigation";
import { OutboxProvider } from "./outbox";
import type { MailPreferences } from "./preferences";
import { AddAccount } from "./screens/AddAccount";
import { Compose } from "./screens/Compose";
import { Contact } from "./screens/Contact";
import { Files } from "./screens/Files";
import { FolderName } from "./screens/FolderName";
import { Mailbox } from "./screens/Mailbox";
import { MessageView } from "./screens/MessageView";
import { Newsletters } from "./screens/Newsletters";
import { Search } from "./screens/Search";
import { Tabs } from "./screens/Tabs";
import { TrustedSenders } from "./screens/TrustedSenders";
import { useTrustedSenders } from "./trusted-senders";

const Stack = createNativeStackNavigator<RootStackParams>();

const INBOX = "INBOX";

/** Odmowy (np. brak uprawnienia) ponowna próba nie zmieni; powtarzamy tylko po błędzie sieci albo serwera. */
const isRefusal = (error: unknown): boolean => error instanceof ApiError && error.status >= 400 && error.status < 500;

function createQueryClient(onUpdateRequired: () => void): QueryClient {
  const onError = (error: unknown) => {
    if (isUpdateRequired(error)) onUpdateRequired();
  };
  return new QueryClient({
    queryCache: new QueryCache({ onError }),
    mutationCache: new MutationCache({ onError }),
    defaultOptions: {
      queries: { staleTime: 30_000, retry: (failures, error) => failures < 1 && !isRefusal(error) },
    },
  });
}

export interface SignedInProps {
  appearance: MobileAppearance;
  onAppearanceChange: (appearance: MobileAppearance) => void;
  preferences: MailPreferences;
  onPreferencesChange: (change: Partial<MailPreferences>) => void;
  onSignOut: () => Promise<void>;
  onUpdateRequired: () => void;
}

/**
 * Aplikacja po zalogowaniu. Pobrana poczta żyje w `QueryClient` tej osoby i znika razem z nim przy wylogowaniu, tak jak
 * kopie otwartych załączników. Start usuwa kopie, które zostały po zamknięciu aplikacji.
 */
export function SignedIn({ onUpdateRequired, ...props }: SignedInProps) {
  const [queryClient] = useState(() => createQueryClient(onUpdateRequired));
  useEffect(() => {
    clearFiles();
    return () => {
      queryClient.clear();
      clearFiles();
    };
  }, [queryClient]);

  // Po powrocie do aplikacji odświeżamy to, co się zestarzało, tak jak przeglądarka po powrocie do karty
  useEffect(() => {
    const subscription = PhoneState.addEventListener("change", (state) => focusManager.setFocused(state === "active"));
    return () => {
      subscription.remove();
      focusManager.setFocused(undefined);
    };
  }, []);

  return (
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <Mail {...props} />
      </ToastProvider>
    </QueryClientProvider>
  );
}

/** Sprawdza dostęp do AvenMail, a potem pokazuje ekrany. */
function Mail({
  appearance,
  onAppearanceChange,
  preferences,
  onPreferencesChange,
  onSignOut,
}: Omit<SignedInProps, "onUpdateRequired">) {
  const { colors, mode } = useMobileTheme();
  const navigation = useNavigationContainerRef<RootStackParams>();
  const { data: me = null } = useQuery({ queryKey: ["me"], queryFn: () => coreClient.getMe() });
  const access = useQuery({ queryKey: ["capabilities"], queryFn: () => client.session.capabilities() });
  const [selection, setSelection] = useState<{ accountId: string | null; folder: string }>({
    accountId: null,
    folder: INBOX,
  });
  const openAccount = useCallback(
    (accountId: string | null) => {
      setSelection({ accountId, folder: INBOX });
      onPreferencesChange({ allMailboxes: false });
    },
    [onPreferencesChange],
  );
  const openAllMailboxes = useCallback(() => {
    setSelection((current) => ({ ...current, folder: INBOX }));
    onPreferencesChange({ allMailboxes: true });
  }, [onPreferencesChange]);
  const openFolder = useCallback<AppState["openFolder"]>(
    (folder) => {
      if (typeof folder === "string") onPreferencesChange({ allMailboxes: false });
      setSelection((current) => ({
        ...current,
        folder: typeof folder === "function" ? folder(current.folder) : folder,
      }));
    },
    [onPreferencesChange],
  );

  const capabilities = access.data;
  // Już tutaj, żeby pierwsza otwarta wiadomość nie pokazała się najpierw bez obrazów
  useTrustedSenders(capabilities !== undefined && canReadMail(capabilities));
  const denial = capabilities ? resolveAccessDenialMessage(capabilities) : null;
  const state = useMemo<AppState | null>(
    () =>
      capabilities && denial === null
        ? {
            me,
            capabilities,
            ...selection,
            openAccount,
            openAllMailboxes,
            openFolder,
            appearance,
            changeAppearance: onAppearanceChange,
            preferences,
            changePreferences: onPreferencesChange,
            signOut: onSignOut,
          }
        : null,
    [
      me,
      capabilities,
      denial,
      selection,
      openAccount,
      openAllMailboxes,
      openFolder,
      appearance,
      onAppearanceChange,
      preferences,
      onPreferencesChange,
      onSignOut,
    ],
  );
  // Tło pod ekranami w kolorze motywu, żeby przejście między nimi nie błysnęło bielą
  const navigationTheme = useMemo(() => {
    const base = mode === "dark" ? DarkTheme : DefaultTheme;
    return { ...base, colors: { ...base.colors, background: colors.screen } };
  }, [colors, mode]);

  if (state) {
    return (
      <AppStateContext value={state}>
        <OutboxProvider navigation={navigation}>
          <NavigationContainer ref={navigation} theme={navigationTheme}>
            <Stack.Navigator screenOptions={{ headerShown: false }}>
              <Stack.Screen name="Tabs" component={Tabs} />
              <Stack.Screen name="Message" component={MessageView} />
              <Stack.Screen name="Contact" component={Contact} />
              <Stack.Screen name="Search" component={Search} />
              <Stack.Screen name="Files" component={Files} />
              <Stack.Screen name="Newsletters" component={Newsletters} />
              <Stack.Screen name="Mailbox" component={Mailbox} />
              <Stack.Screen name="TrustedSenders" component={TrustedSenders} />
              <Stack.Group
                screenOptions={{
                  presentation: "fullScreenModal",
                  animation: Platform.OS === "android" ? "slide_from_bottom" : "default",
                }}
              >
                <Stack.Screen name="Compose" component={Compose} />
                <Stack.Screen name="AddAccount" component={AddAccount} />
                <Stack.Screen name="FolderName" component={FolderName} />
              </Stack.Group>
            </Stack.Navigator>
          </NavigationContainer>
        </OutboxProvider>
      </AppStateContext>
    );
  }
  return (
    <Screen>
      {access.isPending ? (
        <LoadingCard product="avenmail" />
      ) : (
        <NoticeCard
          product="avenmail"
          heading={denial ? "Brak dostępu do AvenMail" : "Nie udało się wczytać AvenMail"}
          person={me ? personLine(me) : undefined}
          tone="warning"
          message={denial ?? describeError(access.error)}
          actions={[
            { label: "Spróbuj ponownie", busy: access.isFetching, onPress: () => void access.refetch() },
            { label: "Wyloguj", onPress: () => void onSignOut() },
          ]}
        />
      )}
    </Screen>
  );
}
