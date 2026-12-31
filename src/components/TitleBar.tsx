import { useEffect, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { BarChart3, Clapperboard, Copy, Minus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { useUiStore, type TabId } from "@/stores/ui";

interface TabDef {
  id: TabId;
  label: string;
  icon: typeof Clapperboard;
}

const TABS: TabDef[] = [
  { id: "editor", label: "Редактор", icon: Clapperboard },
  { id: "analytics", label: "Аналитика", icon: BarChart3 },
];

/**
 * Custom title bar: the native window decorations are switched off in
 * `tauri.conf.json`, so this bar owns dragging (via `data-tauri-drag-region`),
 * the section menu, and the state-aware window controls.
 */
export function TitleBar() {
  const tab = useUiStore((s) => s.tab);
  const setTab = useUiStore((s) => s.setTab);
  const [maximized, setMaximized] = useState(false);
  const [confirmClose, setConfirmClose] = useState(false);

  // The maximised state decides whether the middle button restores or
  // maximises; resize events cover both the title-bar buttons and OS shortcuts.
  useEffect(() => {
    const win = getCurrentWindow();
    let disposed = false;

    void win.isMaximized().then((value) => {
      if (!disposed) setMaximized(value);
    });

    const unlisten = win
      .onResized(() => {
        void win.isMaximized().then((value) => {
          if (!disposed) setMaximized(value);
        });
      })
      .catch(() => undefined);

    return () => {
      disposed = true;
      void unlisten.then((fn) => fn?.());
    };
  }, []);

  async function handleMinimize() {
    await getCurrentWindow().minimize().catch(() => undefined);
  }

  async function handleMaximize() {
    const win = getCurrentWindow();
    // toggleMaximize keeps the state in sync with what Windows actually did.
    await win.toggleMaximize().catch(() => undefined);
    setMaximized(await win.isMaximized().catch(() => false));
  }

  async function handleClose() {
    // Native close is intercepted — ask for confirmation first (п. 8).
    setConfirmClose(true);
  }

  async function confirmWindowClose() {
    await getCurrentWindow().close().catch(() => undefined);
  }

  return (
    <header
      data-tauri-drag-region
      className="relative z-40 flex h-9 shrink-0 select-none items-center justify-between border-b border-border/70 bg-background/80 pr-0 pl-3 backdrop-blur"
    >
      {/* Left: logo */}
      <div
        data-tauri-drag-region
        className="flex min-w-0 items-center gap-2"
      >
        <span
          data-tauri-drag-region
          className="flex size-5 items-center justify-center rounded bg-primary text-primary-foreground"
        >
          <Clapperboard data-tauri-drag-region className="size-3" />
        </span>
        <span
          data-tauri-drag-region
          className="truncate text-xs font-semibold tracking-tight"
        >
          ShortClipper
        </span>
      </div>

      {/* Centre: section menu */}
      <nav
        data-tauri-drag-region
        className="absolute left-1/2 flex -translate-x-1/2 items-center gap-1"
      >
        {TABS.map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              aria-current={active ? "page" : undefined}
              onClick={() => setTab(item.id)}
              className={cn(
                "relative flex items-center gap-1.5 rounded-md px-3 py-1 text-xs transition-colors",
                active
                  ? "bg-accent font-medium text-accent-foreground"
                  : "text-muted-foreground hover:bg-muted hover:text-foreground",
              )}
            >
              <Icon className="size-3.5" />
              {item.label}
            </button>
          );
        })}
      </nav>

      {/* Right: window controls */}
      <div className="flex h-full items-stretch">
        <TitleButton label="Свернуть" onClick={handleMinimize}>
          <Minus className="size-3.5" />
        </TitleButton>
        <TitleButton
          label={maximized ? "Восстановить" : "Развернуть"}
          onClick={handleMaximize}
        >
          {maximized ? (
            <Copy className="size-3.5" />
          ) : (
            <span className="block size-3 border border-current" />
          )}
        </TitleButton>
        <TitleButton
          label="Закрыть"
          danger
          onClick={handleClose}
          className="hover:bg-destructive hover:text-destructive-foreground"
        >
          <X className="size-3.5" />
        </TitleButton>
      </div>

      {/* Close confirmation */}
      <Dialog open={confirmClose} onOpenChange={setConfirmClose}>
        <DialogContent className="sm:max-w-sm" showCloseButton={false}>
          <DialogHeader>
            <DialogTitle>Вы точно хотите закрыть приложение ShortClipper</DialogTitle>
            <DialogDescription>
              Несохранённые изменения могут быть потеряны.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 sm:justify-end">
            <Button variant="outline" onClick={() => setConfirmClose(false)}>
              Отмена
            </Button>
            <Button variant="destructive" onClick={() => void confirmWindowClose()}>
              Закрыть
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </header>
  );
}

function TitleButton({
  label,
  danger,
  className,
  onClick,
  children,
}: {
  label: string;
  danger?: boolean;
  className?: string;
  onClick: () => void | Promise<void>;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      onClick={() => void onClick()}
      className={cn(
        "flex w-11 items-center justify-center text-muted-foreground transition-colors",
        !danger && "hover:bg-muted hover:text-foreground",
        className,
      )}
    >
      {children}
    </button>
  );
}
