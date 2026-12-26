import {
  formatAddresses,
  formatAuthenticationCheck,
  formatSize,
  readerDate,
  senderVerdict,
} from "@aven/client/display";
import { AppText, Banner, EmptyState, Skeleton, useMobileTheme } from "@monorise-team/mobile/ui";
import RefreshCw from "lucide-react-native/icons/refresh-cw";
import ShieldAlert from "lucide-react-native/icons/shield-alert";
import { Platform, StyleSheet, View } from "react-native";
import { describeError } from "../api";
import type { MessageRef } from "../navigation";
import { useMessageDetails } from "../queries";

const MONO_FONT = Platform.select({ ios: "Menlo", android: "monospace" });

function DetailRow({ label, value, mono = false }: { label: string; value: string; mono?: boolean }) {
  return (
    <View style={styles.detailRow}>
      <AppText variant="muted" style={styles.detailLabel}>
        {label}
      </AppText>
      <AppText selectable style={mono ? styles.mono : undefined}>
        {value}
      </AppText>
    </View>
  );
}

/** Szczegóły nagłówków i wynik uwierzytelnienia nadawcy w arkuszu (bez źródła i `.eml`). */
export function MessageDetails({ messageRef }: { messageRef: MessageRef }) {
  const { colors, radius } = useMobileTheme();
  const { data, error, isPending, isFetching, refetch } = useMessageDetails(messageRef, true);

  if (isPending) {
    return (
      <View accessible aria-busy aria-label="Wczytywanie szczegółów wiadomości" style={styles.skeleton}>
        <Skeleton style={styles.skeletonVerdict} />
        <Skeleton style={styles.skeletonLine} />
        <Skeleton style={styles.skeletonLineMedium} />
        <Skeleton style={styles.skeletonLine} />
        <Skeleton style={styles.skeletonLineShort} />
      </View>
    );
  }

  if (error || !data) {
    return (
      <EmptyState
        icon={ShieldAlert}
        title="Nie udało się pobrać szczegółów"
        description={describeError(error)}
        action={{ label: "Spróbuj ponownie", icon: RefreshCw, busy: isFetching, onPress: () => void refetch() }}
      />
    );
  }

  const verdict = senderVerdict(data.authentication, data.from?.address);
  return (
    <View style={styles.content}>
      <Banner tone={verdict.tone} title={verdict.title} message={verdict.description} />
      <View style={styles.rows}>
        <DetailRow label="Od" value={data.from ? formatAddresses([data.from]) : "brak"} />
        {data.sender ? <DetailRow label="Wysłane przez" value={formatAddresses([data.sender])} /> : null}
        {data.replyTo.length > 0 ? <DetailRow label="Odpowiedz do" value={formatAddresses(data.replyTo)} /> : null}
        {data.returnPath ? <DetailRow label="Adres zwrotny" value={data.returnPath} mono /> : null}
        <DetailRow label="Do" value={data.to.length > 0 ? formatAddresses(data.to) : "brak"} />
        {data.cc.length > 0 ? <DetailRow label="DW" value={formatAddresses(data.cc)} /> : null}
        <DetailRow label="Data wysłania" value={data.date ? readerDate(data.date) : "brak"} />
        <DetailRow label="Odebrano" value={data.receivedAt ? readerDate(data.receivedAt) : "brak"} />
        {data.messageId ? <DetailRow label="Identyfikator" value={data.messageId} mono /> : null}
        <DetailRow label="Rozmiar" value={formatSize(data.size)} />
        {data.mailer ? <DetailRow label="Program pocztowy" value={data.mailer} /> : null}
      </View>
      <View
        accessibilityLabel="Uwierzytelnienie nadawcy"
        style={[
          styles.authBox,
          { borderColor: colors.border, backgroundColor: colors.control, borderRadius: radius.row },
        ]}
      >
        <AppText variant="caption" accessibilityRole="header">
          Uwierzytelnienie nadawcy
        </AppText>
        <DetailRow label="SPF" value={formatAuthenticationCheck(data.authentication?.spf)} mono />
        <DetailRow label="DKIM" value={formatAuthenticationCheck(data.authentication?.dkim)} mono />
        <DetailRow label="DMARC" value={formatAuthenticationCheck(data.authentication?.dmarc)} mono />
        <DetailRow label="Serwer sprawdzający" value={data.authentication?.server ?? "brak"} mono />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  skeleton: { padding: 16, gap: 12 },
  skeletonVerdict: { height: 64 },
  skeletonLine: { height: 16 },
  skeletonLineMedium: { height: 16, width: "75%" },
  skeletonLineShort: { height: 16, width: "50%" },
  content: { padding: 16, paddingTop: 4, gap: 16 },
  rows: { gap: 10 },
  detailRow: { gap: 2 },
  detailLabel: { fontSize: 12, lineHeight: 16 },
  mono: { fontFamily: MONO_FONT, fontSize: 13, lineHeight: 18 },
  authBox: { borderWidth: 1, padding: 12, gap: 8 },
});
