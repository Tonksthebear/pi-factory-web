import { Popover } from "@base-ui/react/popover";
import {
  IconBell,
  IconBellOff,
  IconBellRinging,
  IconSend,
} from "@tabler/icons-react";
import { useState } from "react";
import { toast } from "sonner";
import type { NotificationMode, NotificationStatus } from "../api";
import { cn } from "../lib/utils";
import { Badge, type BadgeVariant } from "./ui/Badge";
import { Button } from "./ui/Button";

export interface NotificationsMenuProps {
  status: NotificationStatus;
  onEnable: () => Promise<NotificationStatus>;
  onDisable: () => Promise<NotificationStatus>;
  onSendTest: () => Promise<void>;
}

const MODE_DISPLAY: Record<NotificationMode, { label: string; variant: BadgeVariant }> = {
  off: { label: "Off", variant: "muted" },
  "web-push": { label: "Web Push active", variant: "success" },
  local: { label: "Local notifications active", variant: "accent" },
  blocked: { label: "Blocked in browser", variant: "danger" },
  "cleanup-needed": { label: "Disable incomplete", variant: "warning" },
};

export function NotificationsMenu({
  status,
  onEnable,
  onDisable,
  onSendTest,
}: NotificationsMenuProps) {
  const [busy, setBusy] = useState(false);
  const [testing, setTesting] = useState(false);

  const isActive = status.mode === "web-push" || status.mode === "local";
  const needsCleanup = status.mode === "cleanup-needed";
  const isBlocked = status.mode === "blocked";
  const display = MODE_DISPLAY[status.mode];

  const handleToggle = async () => {
    setBusy(true);
    try {
      if (isActive || needsCleanup) {
        await onDisable();
        toast.success("Notifications disabled");
      } else {
        const next = await onEnable();
        if (next.mode === "web-push") {
          toast.success("Web Push notifications enabled");
        } else if (next.mode === "local") {
          toast.success("Local notifications enabled");
        } else if (next.mode === "blocked") {
          toast.error("Notifications are blocked in your browser");
        }
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to update notifications");
    } finally {
      setBusy(false);
    }
  };

  const handleSendTest = async () => {
    setTesting(true);
    try {
      await onSendTest();
      toast.success("Test notification sent");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to send test notification");
    } finally {
      setTesting(false);
    }
  };

  return (
    <Popover.Root>
      <Popover.Trigger
        aria-label="Notifications"
        className={cn(
          "relative inline-flex h-8 w-8 items-center justify-center rounded-lg border border-transparent",
          "text-[var(--text-muted)] hover:bg-[var(--surface-muted)] hover:text-[var(--text)]",
          "transition-colors cursor-pointer select-none",
          "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)]",
        )}
      >
        {isActive ? (
          <IconBellRinging size={16} className="text-[var(--text)]" />
        ) : isBlocked ? (
          <IconBellOff size={16} className="text-[var(--danger)]" />
        ) : (
          <IconBell size={16} />
        )}
        {isActive && (
          <span
            aria-hidden="true"
            className="absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-[var(--success)]"
          />
        )}
        {needsCleanup && (
          <span
            aria-hidden="true"
            className="absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-[var(--warning)]"
          />
        )}
      </Popover.Trigger>

      <Popover.Portal>
        <Popover.Positioner side="bottom" align="end" sideOffset={8} className="z-50">
          <Popover.Popup
            aria-label="Notification settings"
            className={cn(
              "w-72 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3.5",
              "text-[var(--text)] shadow-[var(--shadow-lg)] focus:outline-none",
            )}
          >
            <div className="flex items-center justify-between gap-2">
              <Popover.Title className="text-xs font-semibold text-[var(--text)]">
                Notifications
              </Popover.Title>
              <Badge variant={display.variant}>{display.label}</Badge>
            </div>

            <Popover.Description className="mt-1.5 text-[11px] leading-relaxed text-[var(--text-muted)]">
              {status.mode === "web-push"
                ? "Push alerts arrive even when this tab is closed."
                : status.mode === "local"
                  ? "Alerts fire in the background over the live connection when this tab is hidden."
                  : status.mode === "cleanup-needed"
                    ? "Previous disable did not finish cleaning up. Retry disable to complete cleanup."
                    : status.mode === "blocked"
                      ? "Allow notifications in your browser site settings, then try again."
                      : "Get notified for cards that need you, failed gates, and merged tasks."}
            </Popover.Description>

            {status.isIosNonStandalone && (
              <p className="mt-2 rounded-lg border border-[var(--border)] bg-[var(--surface-muted)] px-2.5 py-1.5 text-[11px] text-[var(--text-muted)]">
                Add to Home Screen to enable iOS push notifications
              </p>
            )}

            <div className="mt-3 flex items-center gap-2">
              <Button
                variant={isActive || needsCleanup ? "outline" : "primary"}
                size="xs"
                disabled={
                  busy ||
                  (!needsCleanup &&
                    (isBlocked || (!status.localSupported && !status.pushSupported)))
                }
                onClick={handleToggle}
                className="flex-1 justify-center"
              >
                {busy
                  ? "Working..."
                  : needsCleanup
                    ? "Retry disable"
                    : isActive
                      ? "Disable"
                      : "Enable"}
              </Button>
              <Button
                variant="outline"
                size="xs"
                disabled={!isActive || testing}
                onClick={handleSendTest}
              >
                <IconSend size={12} />
                {testing ? "Sending..." : "Send test"}
              </Button>
            </div>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}
