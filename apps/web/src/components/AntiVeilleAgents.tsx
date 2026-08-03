import { useEffect, useMemo } from "react";

import { useAntiVeilleStore } from "../antiVeilleStore";
import { useClientSettings } from "../hooks/useSettings";
import { useThreadShells } from "../state/entities";
import { resolveSidebarV2Status } from "./Sidebar.logic";

/**
 * ANTI-VEILLE — le Mac ne s'endort pas tant qu'une tâche d'agent tourne.
 *
 * La moitié RENDERER du mécanisme : ce composant est le seul endroit qui
 * connaisse à la fois le compteur de tâches actives (le même signal
 * `working` que la veille de fin de tâche) et le réglage
 * `preventSleepWhileAgentsRunning`. Il annonce les deux au process main à
 * chaque changement ; le main décide (fonction pure, testée côté desktop)
 * et répond par l'état RÉEL du blocage, que l'indicateur de la sidebar
 * affiche.
 *
 * Rien à l'écran ici : le composant rend null. Hors desktop (navigateur,
 * vieux shell sans la méthode), il ne fait rien du tout — et l'indicateur
 * reste éteint, puisqu'aucune réponse ne vient jamais l'allumer.
 */
export function AntiVeilleAgents() {
  const threads = useThreadShells();
  const preventSleepEnabled = useClientSettings(
    (settings) => settings.preventSleepWhileAgentsRunning,
  );
  const setPreventingSleep = useAntiVeilleStore((state) => state.setPreventingSleep);

  const activeTaskCount = useMemo(
    () =>
      threads.reduce(
        (count, thread) => (resolveSidebarV2Status(thread) === "working" ? count + 1 : count),
        0,
      ),
    [threads],
  );

  useEffect(() => {
    const setAgentActivity = window.desktopBridge?.setAgentActivity;
    if (setAgentActivity === undefined) return;
    // L'annonce la plus récente gagne : une réponse dépassée par un envoi
    // plus frais ne doit pas écraser l'état de l'indicateur.
    let perimee = false;
    setAgentActivity({ activeTaskCount, preventSleepEnabled })
      .then((state) => {
        if (!perimee) setPreventingSleep(state.preventingSleep);
      })
      .catch((error: unknown) => {
        // Fail-loud dans la console, fail-safe à l'écran : sans réponse, on
        // n'affiche pas un blocage qu'on ne peut pas prouver.
        console.error("[ANTI_VEILLE] setAgentActivity failed", error);
        if (!perimee) setPreventingSleep(false);
      });
    return () => {
      perimee = true;
    };
  }, [activeTaskCount, preventSleepEnabled, setPreventingSleep]);

  // Au démontage (déconnexion, changement de shell), on relâche : un blocage
  // que plus personne ne pilote est une machine qui ne dort plus jamais.
  useEffect(
    () => () => {
      const setAgentActivity = window.desktopBridge?.setAgentActivity;
      if (setAgentActivity === undefined) return;
      setAgentActivity({ activeTaskCount: 0, preventSleepEnabled: false })
        .then(() => useAntiVeilleStore.getState().setPreventingSleep(false))
        .catch(() => {});
    },
    [],
  );

  return null;
}
