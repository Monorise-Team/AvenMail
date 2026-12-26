import { AVENMAIL_PERMISSIONS, CreateFolderRequest, UpdateFolderRequest } from "@aven/contracts";
import { createFolder, deleteFolder, listFolders, updateFolder } from "@aven/mail-engine";
import type { NextRequest } from "next/server";
import { z } from "zod";
import { readJson, route } from "@/server/api";
import { requireUser } from "@/server/auth";
import { policy, withConnectedMailbox } from "@/server/mailboxes";
import { assertPermission } from "@/server/permissions";

export const dynamic = "force-dynamic";

type Params = { id: string };

/** Osoba z prawem do czytania poczty porządkuje też foldery we własnej skrzynce. */
async function requireReader(request: NextRequest) {
  const user = await requireUser(request);
  await assertPermission(user, AVENMAIL_PERMISSIONS.keys["mail.read"]);
  return user;
}

export const GET = route<Params>(async ({ request, params }) => {
  const user = await requireReader(request);
  return withConnectedMailbox(user, params.id, (mailbox) => listFolders(mailbox, policy()));
});

export const POST = route<Params>(
  async ({ request, params }) => {
    const user = await requireReader(request);
    const input = CreateFolderRequest.parse(await readJson(request));
    return withConnectedMailbox(user, params.id, (mailbox) => createFolder(mailbox, policy(), input));
  },
  { status: 201 },
);

export const PATCH = route<Params>(async ({ request, params }) => {
  const user = await requireReader(request);
  const input = UpdateFolderRequest.parse(await readJson(request));
  return withConnectedMailbox(user, params.id, (mailbox) => updateFolder(mailbox, policy(), input));
});

export const DELETE = route<Params>(async ({ request, params }) => {
  const user = await requireReader(request);
  const path = z.string().min(1).max(1000).parse(request.nextUrl.searchParams.get("folder"));
  await withConnectedMailbox(user, params.id, (mailbox) => deleteFolder(mailbox, policy(), path));
  return null;
});
