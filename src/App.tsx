import { useEffect } from "react";
import { AnalyticsView } from "@/components/analytics/AnalyticsView";
import { EditorView } from "@/components/editor/EditorView";
import { ResultsDialog } from "@/components/ResultsDialog";
import { ProcessingOverlay } from "@/components/ThinkingOrbs";
import { TitleBar } from "@/components/TitleBar";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { bootstrap } from "@/lib/actions";
import { onProgress } from "@/lib/ipc";
import { useProcessingStore } from "@/stores/processing";
import { useUiStore } from "@/stores/ui";

/**
 * Application shell: custom title bar (drag region + section menu + window
 * controls), the active section, the ThinkingOrbs processing overlay, the
 * post-render results dialog and toasts. Fully local — no auth.
 */
export default function App() {
  const tab = useUiStore((s) => s.tab);

  useEffect(() => {
    void bootstrap();
    const unsubscribe = onProgress((payload) => {
      const state = useProcessingStore.getState();
      if (state.status === "processing") state.update(payload);
    });
    return unsubscribe;
  }, []);

  return (
    <TooltipProvider delayDuration={200}>
      <div className="flex h-full flex-col overflow-hidden">
        <TitleBar />
        <main className="min-h-0 flex-1">
          {tab === "editor" ? <EditorView /> : <AnalyticsView />}
        </main>
      </div>

      <ProcessingOverlay />
      <ResultsDialog />
      <Toaster theme="dark" position="top-right" richColors closeButton />
    </TooltipProvider>
  );
}
