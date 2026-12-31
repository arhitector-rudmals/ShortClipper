import { create } from "zustand";
import { persist } from "zustand/middleware";
import type {
  SubtitleCue,
  SubtitlePosition,
  SubtitleStyle,
  SubtitleTrack,
} from "@/types/backend";

interface SubtitleState {
  enabled: boolean;
  autoGenerate: boolean;
  language: string;
  track: SubtitleTrack | null;
  /** First cue text — drives the preview overlay. */
  sampleText: string | null;
  /** Every cue of the transcript — lets the preview follow the playhead. */
  cues: SubtitleCue[] | null;
  style: SubtitleStyle;
  position: SubtitlePosition;
  setEnabled: (value: boolean) => void;
  setAutoGenerate: (value: boolean) => void;
  setLanguage: (value: string) => void;
  setTrack: (track: SubtitleTrack | null) => void;
  setSampleText: (text: string | null) => void;
  setCues: (cues: SubtitleCue[] | null) => void;
  setStyle: (patch: Partial<SubtitleStyle>) => void;
  setPosition: (patch: Partial<SubtitlePosition>) => void;
}

const defaultStyle: SubtitleStyle = {
  fontFamily: "Verdana",
  fontSize: 64,
  color: "#FFFFFF",
  backgroundEnabled: false,
  backgroundColor: "#000000",
  backgroundOpacity: 0.6,
  bold: true,
  italic: false,
  lineSpacing: 4,
  width: 900,
  marginV: 80,
  outlineWidth: 0,
  outlineColor: "#000000",
  animation: "none",
  highlightEnabled: true,
  highlightColor: "#FFD60A",
  highlightAnimation: "sweep",
};

/** Bottom-anchored, raised off the bottom edge, centred horizontally. */
const defaultPosition: SubtitlePosition = {
  anchor: "bottom",
  offsetX: 0,
  offsetY: -60,
};

/** Subtitle generation, styling and placement — sent verbatim to Rust. */
export const useSubtitleStore = create<SubtitleState>()(
  persist(
    (set) => ({
      enabled: true,
      autoGenerate: true,
      language: "auto",
      track: null,
      sampleText: null,
      cues: null,
      style: defaultStyle,
      position: defaultPosition,
      setEnabled: (enabled) =>
        set(enabled
          ? { enabled }
          : { enabled, track: null, sampleText: null, cues: null }),
      setAutoGenerate: (autoGenerate) => set({ autoGenerate }),
      setLanguage: (language) => set({ language }),
      setTrack: (track) => set({ track }),
      setSampleText: (sampleText) => set({ sampleText }),
      setCues: (cues) => set({ cues }),
      setStyle: (patch) => set((state) => ({ style: { ...state.style, ...patch } })),
      setPosition: (patch) =>
        set((state) => ({ position: { ...state.position, ...patch } })),
    }),
    {
      name: "shortclipper.subtitles",
      // v1: the shipped look is Verdana 64, white, no outline, bottom-centred
      // with a vertical lift — adopted once for state saved before this version.
      version: 1,
      migrate: (persisted) => {
        const saved = persisted as Partial<SubtitleState> | undefined;
        if (!saved) return saved as unknown as SubtitleState;
        return {
          ...saved,
          style: {
            ...saved.style,
            fontFamily: "Verdana",
            fontSize: 64,
            color: "#FFFFFF",
            outlineWidth: 0,
          },
          position: {
            ...saved.position,
            anchor: "bottom",
            offsetX: 0,
            offsetY: -60,
          },
        } as SubtitleState;
      },
      partialize: (state) => ({
        enabled: state.enabled,
        autoGenerate: state.autoGenerate,
        language: state.language,
        style: state.style,
        position: state.position,
      }),
      // Older persisted states may miss newer style fields (e.g. animation) —
      // layer them over the defaults instead of trusting the stored object.
      merge: (persisted, current) => {
        const saved = persisted as Partial<SubtitleState> | undefined;
        // Older builds stored a horizontal margin instead of the block width —
        // drop it so the default width wins for those saves.
        const savedStyle = {
          ...(saved?.style ?? {}),
        } as Partial<SubtitleStyle> & { marginH?: number };
        delete savedStyle.marginH;
        return {
          ...current,
          ...saved,
          style: { ...defaultStyle, ...savedStyle },
          position: { ...defaultPosition, ...(saved?.position ?? {}) },
        };
      },
    },
  ),
);

export const initialSubtitleStyle = defaultStyle;
export const initialSubtitlePosition = defaultPosition;
