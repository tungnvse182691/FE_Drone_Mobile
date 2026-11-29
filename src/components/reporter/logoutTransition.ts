import { create } from 'zustand';

/** Navigation-only state. Never persisted with authentication or drafts. */
export const useReporterLogout = create<{
  leaving: boolean;
  setLeaving: (leaving: boolean) => void;
}>(set => ({ leaving: false, setLeaving: leaving => set({ leaving }) }));
