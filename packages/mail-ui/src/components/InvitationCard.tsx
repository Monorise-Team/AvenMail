"use client";

import {
  attendeesSummary,
  attendeeStatusLabel,
  displayName,
  errorMessage,
  INVITATION_ANSWER_LABELS,
  invitationHeading,
  invitationLeaf,
  invitationLinkHost,
  invitationNote,
  invitationTime,
  isInvitationOver,
  moreAttendeesLabel,
  repeatLabel,
} from "@aven/client/display";
import { INVITATION_ANSWERS, type Invitation, type InvitationAnswer, type Message } from "@aven/contracts";
import { Banner, Button, cn, useToast } from "@monorise-team/ui";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Calendar, Check, Clock, MapPin, Users, Video } from "lucide-react";
import { useState } from "react";
import { useMailClient } from "../lib/context.js";

/**
 * Karta zaproszenia na spotkanie nad treścią wiadomości (wspólna dla otwartej wiadomości i rozmowy).
 * Spokojna ramka z tokenów, bez białego panelu; czytelna także przy szerokości 320 px.
 */
export function InvitationCard({
  accountId,
  folder,
  uid,
  invitation,
  canSend,
}: {
  accountId: string;
  folder: string;
  uid: number;
  invitation: Invitation;
  canSend: boolean;
}) {
  const { client } = useMailClient();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [showPeople, setShowPeople] = useState(false);
  const messageKey = `${accountId}\0${folder}\0${uid}`;
  const [confirmed, setConfirmed] = useState<{ key: string; answer: InvitationAnswer } | null>(null);

  const answer = confirmed?.key === messageKey ? confirmed.answer : invitation.answer;
  const effective: Invitation =
    confirmed?.key === messageKey
      ? {
          ...invitation,
          answer: confirmed.answer,
          attendees: invitation.attendees.map((person) =>
            person.self ? { ...person, status: confirmed.answer } : person,
          ),
        }
      : invitation;

  const sendAnswer = useMutation({
    mutationFn: (chosen: InvitationAnswer) => client.mail.answerInvitation(accountId, folder, uid, chosen),
    onSuccess: (result) => {
      setConfirmed({ key: messageKey, answer: result.answer });
      queryClient.setQueryData<Message>(["message", accountId, folder, uid], (current) => {
        if (!current?.invitation) return current;
        return {
          ...current,
          invitation: {
            ...current.invitation,
            answer: result.answer,
            attendees: current.invitation.attendees.map((person) =>
              person.self ? { ...person, status: result.answer } : person,
            ),
          },
        };
      });
      // Kopia odpowiedzi trafia do folderu Wysłane
      void queryClient.invalidateQueries({ queryKey: ["messages", accountId] });
      toast({
        tone: "success",
        title: "Wysłano odpowiedź",
        description: invitation.organizer ? `Do: ${invitation.organizer.address}` : undefined,
      });
    },
  });

  const cancelled = effective.type === "cancel";
  const over = isInvitationOver(effective);
  const leaf = invitationLeaf(effective.start);
  const repeat = repeatLabel(effective.repeats);
  const timeText = invitationTime(effective);
  const summary = attendeesSummary(effective);
  const linkHost = effective.link ? invitationLinkHost(effective.link) : null;
  const showJoin = Boolean(effective.link && !over && (effective.type === "request" || effective.type === "event"));
  const showButtons = effective.canAnswer && canSend && !over;
  const note = showButtons ? null : invitationNote(effective, canSend);
  const organizer = effective.organizer;
  const hiddenCount = Math.max(0, effective.attendeeCount - effective.attendees.length);

  const handleAnswer = (chosen: InvitationAnswer) => {
    if (sendAnswer.isPending || chosen === answer) return;
    sendAnswer.mutate(chosen);
  };

  return (
    <section
      aria-label={invitationHeading(effective)}
      className="@container rounded-row border border-border-secondary bg-bg-secondary p-4"
    >
      <div className="flex items-start gap-4">
        {leaf ? (
          <div
            aria-hidden="true"
            className="hidden w-14 shrink-0 flex-col items-center justify-center overflow-hidden rounded-control border border-border-secondary bg-bg-tertiary @sm:flex"
          >
            <span
              className={cn(
                "w-full py-0.5 text-center text-[10px] font-semibold tracking-wide",
                cancelled ? "bg-bg-hover text-danger" : "bg-bg-hover text-text-secondary",
              )}
            >
              {leaf.month}
            </span>
            <span className="py-1.5 text-lg leading-none font-semibold text-text-primary tabular-nums">{leaf.day}</span>
          </div>
        ) : null}

        <div className="flex min-w-0 flex-1 flex-col gap-3">
          <div className="flex flex-col gap-1">
            <p
              className={cn(
                "flex items-center gap-1.5 text-xs font-medium",
                cancelled ? "text-danger" : "text-text-secondary",
              )}
            >
              <Calendar className="size-3.5 shrink-0" aria-hidden="true" />
              <span className="break-words">{invitationHeading(effective)}</span>
            </p>
            <h2
              className={cn(
                "font-display text-base font-semibold break-words text-text-primary",
                cancelled && "line-through",
              )}
            >
              {effective.title || "Bez tytułu"}
            </h2>
          </div>

          <div className="flex flex-col gap-1.5 text-xs text-text-secondary">
            <div className="flex items-start gap-2">
              <Clock className="mt-0.5 size-3.5 shrink-0 text-text-tertiary" aria-hidden="true" />
              <div className="min-w-0 break-words">
                {timeText}
                {repeat ? ` · ${repeat}` : null}
              </div>
            </div>

            {effective.location ? (
              <div className="flex items-start gap-2">
                <MapPin className="mt-0.5 size-3.5 shrink-0 text-text-tertiary" aria-hidden="true" />
                <div className="min-w-0 break-words">{effective.location}</div>
              </div>
            ) : null}

            {organizer ? (
              <div className="flex items-start gap-2">
                <Users className="mt-0.5 size-3.5 shrink-0 text-text-tertiary" aria-hidden="true" />
                <div className="min-w-0 break-words">
                  Zaprasza{" "}
                  {organizer.name && organizer.name !== organizer.address ? (
                    <>
                      <span className="font-medium text-text-primary">{organizer.name}</span>{" "}
                      <span className="text-text-tertiary">({organizer.address})</span>
                    </>
                  ) : (
                    <span className="font-medium text-text-primary">{organizer.address}</span>
                  )}
                </div>
              </div>
            ) : null}

            {summary ? (
              <div className="flex flex-col gap-1.5">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span className="break-words">{summary}</span>
                  {effective.attendees.length > 0 ? (
                    <Button
                      variant="ghost"
                      size="xs"
                      aria-expanded={showPeople}
                      onClick={() => setShowPeople((open) => !open)}
                    >
                      {showPeople ? "Ukryj osoby" : "Pokaż osoby"}
                    </Button>
                  ) : null}
                </div>
                {showPeople ? (
                  <ul className="flex flex-col gap-1 rounded-control border border-border-secondary bg-bg-tertiary p-2.5">
                    {effective.attendees.map((person) => (
                      <li
                        key={person.address.toLowerCase()}
                        className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 text-xs"
                      >
                        <span className="min-w-0 break-words text-text-primary">
                          {displayName(person)}
                          {person.name && person.name !== person.address ? (
                            <span className="text-text-tertiary"> ({person.address})</span>
                          ) : null}
                          {person.self ? <span className="ml-1.5 font-medium text-text-secondary">Ty</span> : null}
                        </span>
                        <span className="shrink-0 text-text-tertiary">{attendeeStatusLabel(person.status)}</span>
                      </li>
                    ))}
                    {hiddenCount > 0 ? (
                      <li className="pt-0.5 text-xs text-text-tertiary">{moreAttendeesLabel(hiddenCount)}</li>
                    ) : null}
                  </ul>
                ) : null}
              </div>
            ) : null}
          </div>

          {showJoin && effective.link ? (
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="outline" size="sm" asChild>
                <a href={effective.link} target="_blank" rel="noopener noreferrer">
                  <Video aria-hidden="true" />
                  Dołącz
                </a>
              </Button>
              {linkHost ? <span className="text-xs break-all text-text-tertiary">{linkHost}</span> : null}
            </div>
          ) : null}

          {showButtons ? (
            <div className="flex flex-col gap-2">
              <div role="group" aria-label="Odpowiedź na zaproszenie" className="flex flex-wrap gap-2">
                {INVITATION_ANSWERS.map((option) => {
                  const selected = answer === option;
                  const sendingThis = sendAnswer.isPending && sendAnswer.variables === option;
                  return (
                    <Button
                      key={option}
                      variant={selected ? "primary" : "secondary"}
                      size="sm"
                      aria-pressed={selected}
                      disabled={sendAnswer.isPending}
                      icon={selected && !sendingThis ? <Check aria-hidden="true" /> : undefined}
                      onClick={() => handleAnswer(option)}
                    >
                      {sendingThis ? "Wysyłanie…" : INVITATION_ANSWER_LABELS[option]}
                    </Button>
                  );
                })}
              </div>
              {sendAnswer.error ? <Banner tone="danger" message={errorMessage(sendAnswer.error)} /> : null}
              {!answer && organizer ? (
                <p className="text-xs break-words text-text-tertiary">Odpowiedź trafi do {organizer.address}.</p>
              ) : null}
            </div>
          ) : note ? (
            <p className="text-xs text-text-tertiary">{note}</p>
          ) : null}
        </div>
      </div>
    </section>
  );
}
