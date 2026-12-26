"use client";

import { FILE_COLORS, fileKind, type FileKind, type MailFile } from "@aven/client/display";
import { cn } from "@monorise-team/ui";
import {
  File,
  FileArchive,
  FileImage,
  FileSpreadsheet,
  FileText,
  FileType,
  Film,
  Mail,
  Music,
  Presentation,
  type LucideIcon,
} from "lucide-react";

const ICONS: Record<FileKind, LucideIcon> = {
  image: FileImage,
  pdf: FileText,
  text: FileText,
  document: FileType,
  sheet: FileSpreadsheet,
  slides: Presentation,
  archive: FileArchive,
  audio: Music,
  video: Film,
  message: Mail,
  other: File,
};

/** Kwadrat z ikoną rodzaju pliku w jego kolorze. */
export function FileIcon({ file, className }: { file: Pick<MailFile, "name" | "contentType">; className?: string }) {
  const kind = fileKind(file);
  const Icon = ICONS[kind];
  const color = `var(--mr-${FILE_COLORS[kind]})`;
  return (
    <span
      aria-hidden
      className={cn("grid size-10 shrink-0 place-items-center rounded-row [&_svg]:size-1/2", className)}
      style={{ color, backgroundColor: `color-mix(in srgb, ${color} 16%, transparent)` }}
    >
      <Icon />
    </span>
  );
}
