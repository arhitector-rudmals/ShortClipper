import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { SourceInfo, SourceKind, VideoInfo } from "@/types/backend";

interface SourceState {
  sourceType: SourceKind;
  filePath: string | null;
  url: string;
  captureSeconds: number;
  /** Height cap for link downloads; null = best available (up to 4K). */
  maxHeight: number | null;
  source: SourceInfo | null;
  video: VideoInfo | null;
  setSourceType: (type: SourceKind) => void;
  setFilePath: (path: string | null) => void;
  setUrl: (url: string) => void;
  setCaptureSeconds: (seconds: number) => void;
  setMaxHeight: (height: number | null) => void;
  setSource: (source: SourceInfo | null) => void;
  setVideo: (video: VideoInfo | null) => void;
  reset: () => void;
}

const initial = {
  sourceType: "file" as SourceKind,
  filePath: null as string | null,
  url: "",
  captureSeconds: 30,
  maxHeight: 1080 as number | null,
  source: null as SourceInfo | null,
  video: null as VideoInfo | null,
};

/** Which video we are clipping and where it came from. */
export const useSourceStore = create<SourceState>()(
  persist(
    (set) => ({
      ...initial,
      setSourceType: (sourceType) => set({ sourceType }),
      setFilePath: (filePath) => set({ filePath }),
      setUrl: (url) => set({ url }),
      setCaptureSeconds: (captureSeconds) => set({ captureSeconds }),
      setMaxHeight: (maxHeight) => set({ maxHeight }),
      setSource: (source) => set({ source }),
      setVideo: (video) => set({ video }),
      reset: () => set(initial),
    }),
    {
      name: "shortclipper.source",
      // The resolved file/URL is transient — never restore absolute paths
      // that may no longer exist after a restart.
      partialize: (state) => ({
        sourceType: state.sourceType,
        url: state.url,
        captureSeconds: state.captureSeconds,
        maxHeight: state.maxHeight,
      }),
      // Older persisted states have no `maxHeight` — keep the default.
      merge: (persisted, current) => {
        const saved = persisted as Partial<SourceState> | undefined;
        return { ...current, ...saved, maxHeight: saved?.maxHeight ?? current.maxHeight };
      },
    },
  ),
);
