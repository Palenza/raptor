import { createEnvironmentRpcQueryAtomFamily } from "@t3tools/client-runtime/state/runtime";
import { WS_METHODS } from "@t3tools/contracts";

import { connectionAtomRuntime } from "../connection/runtime";

/**
 * Les skills du projet AFFICHÉ, demandées à son environnement.
 *
 * Elles ne peuvent pas venir de l'instantané du provider : celui-ci découvre
 * depuis le dossier de travail du SERVEUR, qui n'est pas le projet ouvert à
 * l'écran. Un dossier de skills se relit vite et change dès qu'on écrit une
 * skill : la fraîcheur est courte exprès, et le cache s'efface une fois le
 * panneau refermé.
 */
export const projectSkills = createEnvironmentRpcQueryAtomFamily(connectionAtomRuntime, {
  label: "environment-data:skills:list-project",
  tag: WS_METHODS.skillsListProject,
  staleTimeMs: 5_000,
  idleTtlMs: 60_000,
});
