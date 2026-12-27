import type { Message } from "@aven/client";
import {
  describeSuspiciousLink,
  formatLinkWarnings,
  LINK_OPEN_TITLE,
  LINK_WARNING_TITLE,
  messagePage,
  PAPER,
  UNCONFIRMED_SENDER_MESSAGE,
} from "@aven/client/display";
import { AppText, Banner, Button, useMobileTheme } from "@monorise-team/mobile/ui";
import ImageIcon from "lucide-react-native/icons/image";
import { useMemo, useState } from "react";
import { Alert, Linking, Platform, StyleSheet, View } from "react-native";
import { WebView, type WebViewProps } from "react-native-webview";
import { checkMessageLinks, findSuspiciousLink } from "../link-check";
import { cleanMessageHtml, linkTarget } from "../message-html";
import { useSenderImages } from "../trusted-senders";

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
  /** Od kogo jest wiadomość i czy serwer poczty to potwierdził; decyduje o obrazach z internetu. */
  sender: Pick<Message, "from" | "authentication">;
  /** Biała kartka z kolorami nadawcy zamiast kolorów aplikacji. */
  originalColors: boolean;
  foldHistory: boolean;
  /** Dotknięty adres e-mail; bez prawa wysyłania adres nic nie robi. */
  onWriteTo?: (address: string) => void;
}

/** Treść HTML: oczyszczona, bez dostępu do aplikacji, a obrazy z internetu po zgodzie na wiadomość albo nadawcę. */
export function HtmlMessage({ html, sender, originalColors, foldHistory, onWriteTo }: HtmlMessageProps) {
  const { colors, radius, mode } = useMobileTheme();
  const [imagesShown, setImagesShown] = useState(false);
  const images = useSenderImages(sender);
  const remoteImages = imagesShown || images.visible;
  const messageLinks = useMemo(() => checkMessageLinks(html), [html]);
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
    if (target.kind === "open") {
      const warning = findSuspiciousLink(messageLinks, target.url);
      if (warning) {
        Alert.alert(LINK_OPEN_TITLE, describeSuspiciousLink(warning), [
          { text: "Anuluj", style: "cancel" },
          { text: "Otwórz", onPress: () => void Linking.openURL(target.url).catch(() => null) },
        ]);
      } else {
        void Linking.openURL(target.url).catch(() => null);
      }
    }
    if (target.kind === "write") onWriteTo?.(target.to);
    return false;
  };

  return (
    <View style={styles.body}>
      {messageLinks.warnings.length > 0 ? (
        <Banner
          tone="warning"
          title={LINK_WARNING_TITLE}
          message={formatLinkWarnings(messageLinks.warnings).join("\n")}
        />
      ) : null}
      {message.hasRemoteImages && !remoteImages ? (
        // Jeden przycisk mieści się obok tekstu, dwa stoją pod nim
        <View
          style={[
            styles.notice,
            images.onTrust ? null : styles.noticeRow,
            { borderRadius: radius.row, backgroundColor: colors.control },
          ]}
        >
          <AppText variant="muted" style={images.onTrust ? null : styles.noticeRowText}>
            {images.unconfirmed
              ? UNCONFIRMED_SENDER_MESSAGE
              : "Obrazy z internetu są ukryte, żeby nadawca nie wiedział, że otwierasz wiadomość."}
          </AppText>
          <View style={styles.noticeButtons}>
            <Button
              size="sm"
              variant="outline"
              icon={ImageIcon}
              label="Pokaż obrazy"
              onPress={() => setImagesShown(true)}
            />
            {images.onTrust ? (
              <Button
                size="sm"
                variant="outline"
                label="Zawsze od tego nadawcy"
                busy={images.trusting}
                onPress={images.onTrust}
              />
            ) : null}
          </View>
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
  notice: { gap: 8, paddingHorizontal: 12, paddingVertical: 8 },
  noticeRow: { flexDirection: "row", alignItems: "center" },
  noticeRowText: { flex: 1 },
  noticeButtons: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  paper: { flex: 1, overflow: "hidden", backgroundColor: PAPER.background },
  // Przezroczysty widok strony: treść leży wprost na karcie
  page: { flex: 1, backgroundColor: "transparent" },
});
