import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { BackgroundConfig, BackgroundKind } from "@/types/backend";

export type CanvasAspect = "original" | "16:9" | "9:16" | "1:1";

interface BackgroundState {
  kind: BackgroundKind;
  color: string;
  imagePath: string | null;
  blurStrength: number;
  /** Output canvas ratio — background is only visible when it differs. */
  aspect: CanvasAspect;
  setKind: (kind: BackgroundKind) => void;
  setColor: (color: string) => void;
  setImagePath: (path: string | null) => void;
  setBlurStrength: (value: number) => void;
  setAspect: (aspect: CanvasAspect) => void;
  toConfig: () => BackgroundConfig;
}

/** Clip canvas background: solid colour, static image or blurred frame. */
export const useBackgroundStore = create<BackgroundState>()(
  persist(
    (set, get) => ({
      kind: "blur",
      color: "#0B0B0F",
      imagePath: null,
      blurStrength: 40,
      aspect: "9:16",
      setKind: (kind) => set({ kind }),
      setColor: (color) => set({ color }),
      setImagePath: (imagePath) => set({ imagePath }),
      setBlurStrength: (blurStrength) => set({ blurStrength }),
      setAspect: (aspect) => set({ aspect }),
      toConfig: () => ({
        kind: get().kind,
        color: get().color,
        imagePath: get().imagePath,
        blurStrength: get().blurStrength,
      }),
    }),
    { name: "shortclipper.background" },
  ),
);

/** Resolves the chosen aspect to concrete canvas pixels (0 = source size). */
export function canvasSize(
  aspect: CanvasAspect,
  source?: { width: number; height: number } | null,
): { width: number; height: number } {
  switch (aspect) {
    case "16:9":
      return { width: 1920, height: 1080 };
    case "9:16":
      return { width: 1080, height: 1920 };
    case "1:1":
      return { width: 1080, height: 1080 };
    default:
      return { width: source?.width ?? 0, height: source?.height ?? 0 };
  }
}
