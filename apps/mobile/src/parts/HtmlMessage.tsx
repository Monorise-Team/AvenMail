import { messagePage, PAPER } from "@aven/client/display";
import { AppText, Button, useMobileTheme } from "@monorise-team/mobile/ui";
import ImageIcon from "lucide-react-native/icons/image";
import { useMemo, useState } from "react";
import { Linking, Platform, StyleSheet, View } from "react-native";
import { WebView, type WebViewProps } from "react-native-webview";
import { cleanMessageHtml, linkTarget } from "../message-html";

/** Widok strony bez JavaScriptu, ciasteczek, pamięci na dysku i dostępu do plików. */
const ISOLATED: Partial<WebViewProps> = {
  javaScriptEnabled: false,
  domStorageEnabled: false,
  incognito: true,
  cacheEnabled: false,
  sharedCookiesEnabled: false,
  thirdPartyCookiesEnabled: false,
  allowFileAccess: false,
  mixedContentMode: "never",
  allowsLinkPreview: false,
  // Lista, nie sam tekst: na Androidzie inny typ zamyka aplikację
  dataDetectorTypes: ["none"],
  // Każdy adres trafia do `openLink`; bez tego biblioteka sama otwiera adresy spoza listy
  originWhitelist: ["*"],
  setSupportMultipleWindows: false,
};

export interface HtmlMessageProps {
  html: string;
  /** Biała kartka z kolorami nadawcy zamiast kolorów aplikacji. */
  originalColors: boolean;
  foldHistory: boolean;
  /** Dotknięty adres e-mail; bez prawa wysyłania adres nic nie robi. */
  onWriteTo?: (address: string) => void;
}

/** Treść HTML: oczyszczona, bez dostępu do aplikacji, z obrazami z internetu dopiero po zgodzie osoby. */
export function HtmlMessage({ html, originalColors, foldHistory, onWriteTo }: HtmlMessageProps) {
  const { colors, radius, mode } = useMobileTheme();
  const [remoteImages, setRemoteImages] = useState(false);
  const message = useMemo(
    () => cleanMessageHtml(html, { remoteImages, mode: originalColors ? null : mode, foldHistory }),
    [html, remoteImages, originalColors, mode, foldHistory],
  );
  const source = useMemo(() => {
    const card = { mode, text: colors.text, link: colors.accentText, border: colors.border };
    return {
      html: messagePage(message.html, { remoteImages, target: "phone", colors: originalColors ? null : card }),
    };
  }, [message, remoteImages, originalColors, mode, colors]);

  const openLink: WebViewProps["onShouldStartLoadWithRequest"] = ({ url, navigationType }) => {
    const target = linkTarget(url);
    if (target.kind === "page") return true;
    // iPhone mówi, czy to dotknięcie; strona nie może otworzyć niczego sama
    if (Platform.OS === "ios" && navigationType !== "click") return false;
    if (target.kind === "open") void Linking.openURL(target.url).catch(() => null);
    if (target.kind === "write") onWriteTo?.(target.to);
    return false;
  };

  return (
    <View style={styles.body}>
      {message.hasRemoteImages && !remoteImages ? (
        <View style={[styles.notice, { borderRadius: radius.row, backgroundColor: colors.control }]}>
          <AppText variant="muted" style={styles.noticeText}>
            Obrazy z internetu są ukryte, żeby nadawca nie wiedział, że otwierasz wiadomość.
          </AppText>
          <Button
            size="sm"
            variant="outline"
            icon={ImageIcon}
            label="Pokaż obrazy"
            onPress={() => setRemoteImages(true)}
          />
        </View>
      ) : null}
      <View style={originalColors ? [styles.paper, { borderRadius: radius.row }] : styles.page}>
        <WebView
          {...ISOLATED}
          source={source}
          onShouldStartLoadWithRequest={openLink}
          accessibilityLabel="Treść wiadomości"
          style={styles.page}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  body: { flex: 1, gap: 8, padding: 8, paddingTop: 0 },
  notice: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "flex-end",
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  noticeText: { flexGrow: 1, flexShrink: 1, flexBasis: 180 },
  paper: { flex: 1, overflow: "hidden", backgroundColor: PAPER.background },
  // Przezroczysty widok strony: treść leży wprost na karcie
  page: { flex: 1, backgroundColor: "transparent" },
});
