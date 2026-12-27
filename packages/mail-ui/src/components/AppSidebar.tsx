"use client";

import type { Me } from "@aven/contracts";
import {
  AppSwitcher,
  SidebarCollapseButton,
  SidebarItem,
  SidebarLink,
  ThemedProductIcon,
  cn,
  useHotkeys,
  useSidebar,
} from "@monorise-team/ui";
import { ArrowLeftRight, LogOut, Settings } from "lucide-react";
import { switchAccountHref } from "../lib/access.js";
import { appSwitchHref } from "../lib/app-links.js";
import { useMailClient } from "../lib/context.js";
import { FIXED_SHORTCUTS } from "../lib/shortcuts.js";
import { APPEARANCE_SECTION, openHash, VIEW_HASHES, type AppView } from "../lib/views.js";

/** Kończy sesję AvenMail i otwiera wybór konta Monorise (ADR-0116). Działa tylko w przeglądarce. */
export function switchAccount(): void {
  const { pathname, search, hash } = window.location;
  window.location.assign(switchAccountHref(pathname, search, hash));
}

/** Skróty „Ustawień” wspólne dla wszystkich aplikacji Monorise. */
const SETTINGS_HOTKEYS = {
  [FIXED_SHORTCUTS.settings]: () => openHash(VIEW_HASHES.settings),
  [FIXED_SHORTCUTS.appearance]: () => openHash(APPEARANCE_SECTION.href),
};

export function useSettingsHotkeys(): void {
  useHotkeys(SETTINGS_HOTKEYS, { ignoreWhenModalOpen: true });
}

/**
 * Nagłówek paska: ikona, firma, osoba i przełącznik aplikacji (ADR-0118). Przełącznika nie ma w aplikacji na komputer
 * ani w trybie wsparcia, bo operator nie przechodzi do innych aplikacji firmy.
 */
export function AppSidebarHeader({ me }: { me: Me }) {
  const { platform } = useMailClient();
  const { collapsed } = useSidebar();
  const { email } = me.account;
  const switcher =
    platform === "web" && !me.support && email !== null ? (
      <AppSwitcher
        apps={me.apps}
        current="avenmail"
        hrefFor={(app) => appSwitchHref(app, email, window.location.origin)}
        className={collapsed ? undefined : "-my-1.5"}
      />
    ) : null;
  if (collapsed) {
    return (
      <div className="flex flex-col items-center gap-2 pt-3 pb-2">
        <div title={`AvenMail · ${me.organization.name} · ${me.employee.fullName}`}>
          <ThemedProductIcon product="avenmail" size={32} alt="" />
        </div>
        {switcher}
      </div>
    );
  }
  return (
    <div className="flex items-start gap-2.5 px-3 pt-3 pb-2">
      <ThemedProductIcon product="avenmail" size={32} alt="" className="mt-0.5" />
      <div className="min-w-0 flex-1">
        <div className="flex items-center justify-between gap-2">
          <p className="text-xs font-medium tracking-wide text-text-tertiary uppercase">AvenMail</p>
          {switcher}
        </div>
        <p className="truncate text-sm font-semibold text-text-primary">{me.organization.name}</p>
        <p className="truncate text-xs text-text-secondary">{me.employee.fullName}</p>
      </div>
    </div>
  );
}

/** Stopka paska: „Ustawienia”, „Przełącz konto” (tylko osoba z firmy w przeglądarce), „Wyloguj” i zwijanie. */
export function AppSidebarFooter({
  me,
  view,
  busy,
  onSignOut,
}: {
  me: Me;
  view: AppView;
  busy: boolean;
  onSignOut: () => void;
}) {
  const { platform } = useMailClient();
  const { collapsed } = useSidebar();
  return (
    <div className={cn("flex w-full flex-col gap-1", collapsed && "items-center")}>
      <SidebarLink
        href={VIEW_HASHES.settings}
        icon={<Settings aria-hidden />}
        label="Ustawienia"
        active={view === "settings"}
      />
      {platform === "web" && !me.support ? (
        <SidebarItem
          icon={<ArrowLeftRight aria-hidden />}
          label="Przełącz konto"
          onClick={switchAccount}
          disabled={busy}
        />
      ) : null}
      <SidebarItem icon={<LogOut aria-hidden />} label="Wyloguj" onClick={onSignOut} disabled={busy} />
      <SidebarCollapseButton />
    </div>
  );
}
