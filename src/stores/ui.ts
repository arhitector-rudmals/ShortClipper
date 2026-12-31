import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { ToolStatus } from "@/types/backend";

export type TabId = "editor" | "analytics";

interface UiState {
  tab: TabId;
  tools: ToolStatus | null;
  setTab: (tab: TabId) => void;
  setTools: (tools: ToolStatus | null) => void;
}

/** Which top-nav tab is active — preserved across switches. */
export const useUiStore = create<UiState>()(
  persist(
    (set) => ({
      tab: "editor",
      tools: null,
      setTab: (tab) => set({ tab }),
      setTools: (tools) => set({ tools }),
    }),
    { name: "shortclipper.ui", partialize: (state) => ({ tab: state.tab }) },
  ),
);
