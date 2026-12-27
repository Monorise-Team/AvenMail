import { describe, expect, it } from "vitest";
import {
  canManageMailboxes,
  canReadMail,
  canSendMail,
  DEFAULT_NO_ACCESS_MESSAGE,
  DEFAULT_NO_ROLE_MESSAGE,
  resolveAccessDenialMessage,
} from "../src/display/index.js";

describe("stan dostępu do AvenMail", () => {
  it("blokuje dostęp, gdy konto nie ma włączonego produktu AvenMail", () => {
    expect(
      resolveAccessDenialMessage({
        hasProductAccess: false,
        readMail: false,
        sendMail: false,
        manageMailboxes: false,
        manageTemplates: false,
      }),
    ).toBe(DEFAULT_NO_ACCESS_MESSAGE);
  });

  it("blokuje dostęp, gdy produkt jest włączony, ale konto nie ma żadnej roli", () => {
    expect(
      resolveAccessDenialMessage({
        hasProductAccess: true,
        readMail: false,
        sendMail: false,
        manageMailboxes: false,
        manageTemplates: false,
      }),
    ).toBe(DEFAULT_NO_ROLE_MESSAGE);
  });

  it("wpuszcza osobę z dostępem do produktu i co najmniej jednym uprawnieniem", () => {
    const userCaps = {
      hasProductAccess: true,
      readMail: true,
      sendMail: true,
      manageMailboxes: false,
      manageTemplates: false,
    };
    expect(resolveAccessDenialMessage(userCaps)).toBeNull();
    expect(canReadMail(userCaps)).toBe(true);
    expect(canSendMail(userCaps)).toBe(true);
    expect(canManageMailboxes(userCaps)).toBe(false);

    const adminCaps = { ...userCaps, manageMailboxes: true };
    expect(resolveAccessDenialMessage(adminCaps)).toBeNull();
    expect(canManageMailboxes(adminCaps)).toBe(true);
  });
});
