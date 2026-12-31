import { create } from "zustand";
import type { AppError, ProgressPayload, RenderSummary } from "@/types/backend";

export type ProcessingStatus = "idle" | "processing" | "done" | "error";

interface ProcessingState {
  status: ProcessingStatus;
  /** Name of the long-running action, e.g. «Загрузка источника» / «Рендеринг». */
  action: string;
  progress: ProgressPayload | null;
  summary: RenderSummary | null;
  error: AppError | null;
  start: (action: string) => void;
  update: (payload: ProgressPayload) => void;
  succeed: (summary?: RenderSummary | null) => void;
  fail: (error: AppError) => void;
  reset: () => void;
}

const idleProgress: ProgressPayload = {
  stage: "preparing",
  percent: 0,
  message: "",
  clipIndex: 0,
  clipCount: 0,
};

/**
 * The single source of truth for the ThinkingOrbs overlay: only this state
 * decides whether an indicator is on screen.
 */
export const useProcessingStore = create<ProcessingState>((set) => ({
  status: "idle",
  action: "",
  progress: null,
  summary: null,
  error: null,
  start: (action) =>
    set({ status: "processing", action, progress: idleProgress, error: null }),
  update: (progress) => set({ progress }),
  succeed: (summary = null) =>
    set((state) => ({
      status: "done",
      summary,
      progress: {
        stage: "done",
        percent: 100,
        message: summary
          ? `Готово — клипов: ${summary.files.length}`
          : "Готово",
        clipIndex: 0,
        clipCount: 0,
      },
      error: null,
      action: state.action,
    })),
  fail: (error) =>
    set((state) => ({
      status: "error",
      error,
      action: state.action,
      progress:
        state.progress ?? { ...idleProgress, message: error.message },
    })),
  reset: () =>
    set({
      status: "idle",
      action: "",
      progress: null,
      summary: null,
      error: null,
    }),
}));
