import { Tabs as BaseTabs } from "@base-ui/react/tabs";
import type { ComponentPropsWithoutRef } from "react";
import { cn } from "../../lib/utils";

function mergeClassName<S>(
  base: string,
  extra?: string | ((state: S) => string | undefined),
): string | ((state: S) => string) {
  if (typeof extra === "function") {
    return (state: S) => cn(base, extra(state));
  }
  return cn(base, extra);
}

export function TabsRoot({
  className,
  ...props
}: ComponentPropsWithoutRef<typeof BaseTabs.Root>) {
  return (
    <BaseTabs.Root
      className={mergeClassName("flex flex-col min-h-0", className)}
      {...props}
    />
  );
}

export function TabsList({
  className,
  ...props
}: ComponentPropsWithoutRef<typeof BaseTabs.List>) {
  return (
    <BaseTabs.List
      className={mergeClassName(
        "inline-flex items-center gap-1 rounded-lg bg-[var(--surface-muted)] p-1 border border-[var(--border)]",
        className,
      )}
      {...props}
    />
  );
}

export function TabsTab({
  className,
  ...props
}: ComponentPropsWithoutRef<typeof BaseTabs.Tab>) {
  return (
    <BaseTabs.Tab
      className={mergeClassName(
        "inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer select-none text-[var(--text-muted)] hover:text-[var(--text)] data-[active]:bg-[var(--surface)] data-[active]:text-[var(--text)] data-[active]:shadow-xs focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)]",
        className,
      )}
      {...props}
    />
  );
}

export function TabsPanel({
  className,
  ...props
}: ComponentPropsWithoutRef<typeof BaseTabs.Panel>) {
  return (
    <BaseTabs.Panel
      className={mergeClassName("min-h-0 flex-1", className)}
      {...props}
    />
  );
}
