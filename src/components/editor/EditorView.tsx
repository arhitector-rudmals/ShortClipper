import { useEffect } from "react";
import { PreviewArea } from "@/components/editor/PreviewArea";
import { SettingsPanel } from "@/components/editor/SettingsPanel";
import { SourcePanel } from "@/components/editor/SourcePanel";
import { refreshPlan } from "@/lib/actions";
import { useClipStore } from "@/stores/clips";
import { useSourceStore } from "@/stores/source";

/**
 * Editor: source selection (left), full-height live preview (centre) and
 * the settings panel (right). Re-plans the clip windows whenever the source
 * or the clip settings change.
 */
export function EditorView() {
  const video = useSourceStore((s) => s.video);
  const durationMode = useClipStore((s) => s.durationMode);
  const exactDuration = useClipStore((s) => s.exactDuration);
  const minDuration = useClipStore((s) => s.minDuration);
  const maxDuration = useClipStore((s) => s.maxDuration);
  const clipCount = useClipStore((s) => s.clipCount);

  useEffect(() => {
    if (!video) return;
    const timer = window.setTimeout(() => void refreshPlan(), 150);
    return () => window.clearTimeout(timer);
  }, [
    video,
    durationMode,
    exactDuration,
    minDuration,
    maxDuration,
    clipCount,
  ]);

  return (
    <div className="grid h-full min-h-0 grid-cols-1 gap-3 overflow-y-auto scroll-fade p-3 lg:grid-cols-[290px_minmax(0,1fr)_348px] lg:overflow-hidden">
      <div className="min-h-0">
        <SourcePanel />
      </div>

      <div className="min-h-0">
        <PreviewArea />
      </div>

      <div className="min-h-0">
        <SettingsPanel />
      </div>
    </div>
  );
}
