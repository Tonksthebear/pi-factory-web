import { IconChecklist, IconFolder, IconHome, IconTerminal2 } from "@tabler/icons-react";
import { cn } from "../lib/utils";

export type MobileTab = "today" | "work" | "threads" | "projects";

export interface MobileNavProps {
  activeTab: MobileTab;
  openCardCount: number;
  onChange: (tab: MobileTab) => void;
}

const ITEMS: Array<{ id: MobileTab; label: string; icon: typeof IconHome }> = [
  { id: "today", label: "Today", icon: IconHome },
  { id: "work", label: "Work", icon: IconChecklist },
  { id: "threads", label: "Threads", icon: IconTerminal2 },
  { id: "projects", label: "Projects", icon: IconFolder },
];

export function MobileNav({ activeTab, openCardCount, onChange }: MobileNavProps) {
  return (
    <nav
      aria-label="Mobile navigation"
      className="sticky bottom-0 z-30 border-t border-[var(--border)] bg-[var(--surface)]/95 backdrop-blur-sm safe-area-bottom"
    >
      <div className="grid grid-cols-4 px-2 pt-1.5">
        {ITEMS.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              aria-current={active ? "page" : undefined}
              onClick={() => onChange(item.id)}
              className={cn(
                "relative flex flex-col items-center justify-center gap-0.5 rounded-lg py-1.5 text-[11px] font-medium transition-colors cursor-pointer",
                active
                  ? "text-[var(--accent-text)]"
                  : "text-[var(--text-muted)] hover:text-[var(--text)]",
              )}
            >
              <span className="relative">
                <Icon size={18} />
                {item.id === "today" && openCardCount > 0 && (
                  <span className="absolute -right-2 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-[var(--warning)] px-1 text-[10px] font-bold text-black">
                    {openCardCount}
                  </span>
                )}
              </span>
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
