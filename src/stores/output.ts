import { create } from "zustand";

interface OutputState {
  /** Absolute folder clips are written to; `null` until Rust resolves it. */
  folder: string | null;
  setFolder: (folder: string | null) => void;
}

/** Output location — resolved to the Desktop by Rust on first launch. */
export const useOutputStore = create<OutputState>((set) => ({
  folder: null,
  setFolder: (folder) => set({ folder }),
}));
