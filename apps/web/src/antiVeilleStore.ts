import { create } from "zustand";

/**
 * L'état RÉEL de l'anti-veille, tel que le process main l'a répondu.
 *
 * Une seule source pour l'indicateur d'interface : la réponse du
 * `setAgentActivity` IPC — jamais une déduction locale « ça devrait
 * bloquer ». Si le main n'a pas bloqué (pas de bridge, erreur), l'UI ne le
 * prétend pas.
 */
interface AntiVeilleState {
  readonly preventingSleep: boolean;
  readonly setPreventingSleep: (preventingSleep: boolean) => void;
}

export const useAntiVeilleStore = create<AntiVeilleState>()((set) => ({
  preventingSleep: false,
  setPreventingSleep: (preventingSleep) => set({ preventingSleep }),
}));
