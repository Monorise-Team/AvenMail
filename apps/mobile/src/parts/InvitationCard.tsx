import {
  attendeesSummary,
  attendeeStatusLabel,
  displayName,
  INVITATION_ANSWER_LABELS,
  invitationHeading,
  invitationLinkHost,
  invitationNote,
  invitationTime,
  isInvitationOver,
  moreAttendeesLabel,
  repeatLabel,
} from "@aven/client/display";
import { INVITATION_ANSWERS, type Invitation, type InvitationAnswer } from "@aven/contracts";
import { AppText, Banner, Button, useMobileTheme, useToast, type IconComponent } from "@monorise-team/mobile/ui";
import Calendar from "lucide-react-native/icons/calendar";
import Check from "lucide-react-native/icons/check";
import Clock from "lucide-react-native/icons/clock";
import MapPin from "lucide-react-native/icons/map-pin";
import UserRound from "lucide-react-native/icons/user-round";
import Users from "lucide-react-native/icons/users";
import Video from "lucide-react-native/icons/video";
import { useState, type ReactNode } from "react";
import { Linking, StyleSheet, View } from "react-native";
import { describeError } from "../api";
import type { MessageRef } from "../navigation";
import { useAnswerInvitation } from "../queries";

function Line({ icon: Icon, children }: { icon: IconComponent; children: ReactNode }) {
  const { colors } = useMobileTheme();
  return (
    <View style={styles.line}>
      <View style={styles.lineIcon}>
        <Icon size={15} color={colors.textMuted} />
      </View>
      <View style={styles.lineText}>{children}</View>
    </View>
  );
}

/** Zaproszenie na spotkanie nad treścią wiadomości, z tymi samymi tekstami i zasadami co w przeglądarce. */
export function InvitationCard({
  invitation,
  messageRef,
  canSend,
}: {
  invitation: Invitation;
  messageRef: MessageRef;
  canSend: boolean;
}) {
  const { colors, radius } = useMobileTheme();
  const { toast } = useToast();
  const send = useAnswerInvitation(messageRef);
  const [showPeople, setShowPeople] = useState(false);
  const { answer, attendees, link, organizer } = invitation;

  const cancelled = invitation.type === "cancel";
  const over = isInvitationOver(invitation);
  const repeat = repeatLabel(invitation.repeats);
  // Odpowiedź jednej osoby jest już w nagłówku
  const summary = invitation.type === "reply" ? null : attendeesSummary(invitation);
  const joinLink = link && !over && (invitation.type === "request" || invitation.type === "event") ? link : null;
  const showAnswers = invitation.canAnswer && canSend && !over;
  const note = showAnswers ? null : invitationNote(invitation);
  const hiddenCount = Math.max(0, invitation.attendeeCount - attendees.length);
  const headingColor = cancelled ? colors.dangerText : colors.textSecondary;

  const sendAnswer = (chosen: InvitationAnswer) => {
    if (send.isPending || chosen === answer) return;
    send.mutate(chosen, {
      onSuccess: () =>
        toast({
          tone: "success",
          title: "Wysłano odpowiedź",
          description: organizer ? `Do: ${organizer.address}` : undefined,
        }),
    });
  };

  return (
    <View style={[styles.card, { borderColor: colors.border, borderRadius: radius.row }]}>
      <View style={styles.headings}>
        <View style={styles.kind}>
          <Calendar size={15} color={headingColor} />
          <AppText variant="muted" style={[styles.kindLabel, { color: headingColor }]}>
            {invitationHeading(invitation)}
          </AppText>
        </View>
        <AppText variant="heading" selectable style={cancelled ? styles.cancelled : undefined}>
          {invitation.title || "Bez tytułu"}
        </AppText>
      </View>

      <View style={styles.lines}>
        <Line icon={Clock}>
          <AppText variant="secondary" selectable>
            {invitationTime(invitation)}
            {repeat ? ` · ${repeat}` : null}
          </AppText>
        </Line>
        {invitation.location ? (
          <Line icon={MapPin}>
            <AppText variant="secondary" selectable>
              {invitation.location}
            </AppText>
          </Line>
        ) : null}
        {organizer ? (
          <Line icon={UserRound}>
            <AppText variant="secondary" selectable>
              Zaprasza{" "}
              <AppText variant="secondary" style={[styles.strong, { color: colors.text }]}>
                {displayName(organizer)}
              </AppText>
              {organizer.name && organizer.name !== organizer.address ? ` (${organizer.address})` : null}
              {organizer.self ? " · Ty" : null}
            </AppText>
          </Line>
        ) : null}
        {summary ? (
          <Line icon={Users}>
            <AppText variant="secondary">{summary}</AppText>
            {attendees.length > 0 ? (
              <Button
                label={showPeople ? "Ukryj osoby" : "Pokaż osoby"}
                variant="secondary"
                size="sm"
                onPress={() => setShowPeople((shown) => !shown)}
                style={styles.peopleButton}
              />
            ) : null}
          </Line>
        ) : null}
      </View>

      {summary && showPeople ? (
        <View style={[styles.people, { borderColor: colors.border, borderRadius: radius.control }]}>
          {attendees.map((person) => (
            <View key={person.address.toLowerCase()} accessible style={styles.person}>
              <AppText style={styles.personName}>
                {displayName(person)}
                {person.self ? " · Ty" : null}
              </AppText>
              <AppText variant="muted">{attendeeStatusLabel(person.status)}</AppText>
            </View>
          ))}
          {hiddenCount > 0 ? <AppText variant="muted">{moreAttendeesLabel(hiddenCount)}</AppText> : null}
        </View>
      ) : null}

      {joinLink ? (
        <View style={styles.row}>
          <Button
            label="Dołącz"
            icon={Video}
            variant="outline"
            size="sm"
            onPress={() => void Linking.openURL(joinLink).catch(() => null)}
          />
          <AppText variant="muted" style={styles.linkHost}>
            {invitationLinkHost(joinLink)}
          </AppText>
        </View>
      ) : null}

      {showAnswers ? (
        <View style={styles.answers}>
          <View style={styles.row}>
            {INVITATION_ANSWERS.map((option) => {
              const chosen = answer === option;
              const sending = send.isPending && send.variables === option;
              return (
                <Button
                  key={option}
                  label={sending ? "Wysyłanie…" : INVITATION_ANSWER_LABELS[option]}
                  icon={chosen ? Check : undefined}
                  variant={chosen ? "primary" : "outline"}
                  size="sm"
                  busy={sending}
                  disabled={send.isPending}
                  onPress={() => sendAnswer(option)}
                />
              );
            })}
          </View>
          {send.error ? <Banner tone="danger" message={describeError(send.error)} /> : null}
          {answer ? (
            <AppText variant="muted">Twoja odpowiedź: {INVITATION_ANSWER_LABELS[answer]}. Możesz ją zmienić.</AppText>
          ) : organizer ? (
            <AppText variant="muted">Odpowiedź trafi do {organizer.address}.</AppText>
          ) : null}
        </View>
      ) : note ? (
        <AppText variant="muted">{note}</AppText>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { marginHorizontal: 16, marginBottom: 16, borderWidth: 1, padding: 14, gap: 12 },
  headings: { gap: 4 },
  kind: { flexDirection: "row", alignItems: "center", gap: 6 },
  kindLabel: { flexShrink: 1, fontWeight: "500" },
  cancelled: { textDecorationLine: "line-through" },
  lines: { gap: 8 },
  line: { flexDirection: "row", gap: 8 },
  lineIcon: { paddingTop: 3 },
  lineText: { flex: 1, alignItems: "flex-start" },
  strong: { fontWeight: "600" },
  peopleButton: { marginLeft: -12, marginTop: 2 },
  people: { borderWidth: 1, padding: 12, gap: 8 },
  person: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", columnGap: 12 },
  personName: { flexShrink: 1 },
  row: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8 },
  linkHost: { flexShrink: 1 },
  answers: { gap: 8 },
});
