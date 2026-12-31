import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { ClipPlan, DurationMode } from "@/types/backend";

interface ClipState {
  durationMode: DurationMode;
  exactDuration: number;
  minDuration: number;
  maxDuration: number;
  clipCount: number;
  crf: number;
  preset: string;
  filenamePattern: string;
  plan: ClipPlan[] | null;
  planError: string | null;
  setDurationMode: (mode: DurationMode) => void;
  setExactDuration: (value: number) => void;
  setMinDuration: (value: number) => void;
  setMaxDuration: (value: number) => void;
  setClipCount: (value: number) => void;
  setCrf: (value: number) => void;
  setPreset: (value: string) => void;
  setFilenamePattern: (value: string) => void;
  setPlan: (plan: ClipPlan[] | null) => void;
  setPlanError: (error: string | null) => void;
}

/** How many clips of what length get cut out of the source. */
export const useClipStore = create<ClipState>()(
  persist(
    (set) => ({
      durationMode: "exact",
      exactDuration: 60,
      minDuration: 5,
      maxDuration: 30,
      clipCount: 3,
      crf: 20,
      preset: "veryfast",
      filenamePattern: "clip-{index}",
      plan: null,
      planError: null,
      setDurationMode: (durationMode) => set({ durationMode, plan: null }),
      setExactDuration: (exactDuration) => set({ exactDuration, plan: null }),
      setMinDuration: (minDuration) => set({ minDuration, plan: null }),
      setMaxDuration: (maxDuration) => set({ maxDuration, plan: null }),
      setClipCount: (clipCount) => set({ clipCount, plan: null }),
      setCrf: (crf) => set({ crf }),
      setPreset: (preset) => set({ preset }),
      setFilenamePattern: (filenamePattern) => set({ filenamePattern }),
      setPlan: (plan) => set({ plan, planError: null }),
      setPlanError: (planError) => set({ planError }),
    }),
    {
      name: "shortclipper.clips",
      // v1: shipped defaults changed to 60 s / 3 clips — adopt them once for
      // state persisted before this version (merge keeps everything else).
      version: 1,
      migrate: (persisted) => {
        const saved = persisted as Partial<ClipState> | undefined;
        if (!saved) return saved as unknown as ClipState;
        return { ...saved, exactDuration: 60, clipCount: 3 } as ClipState;
      },
    },
  ),
);
