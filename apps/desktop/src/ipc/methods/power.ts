import {
  DesktopAgentActivitySchema,
  DesktopPowerSaveBlockStateSchema,
} from "@t3tools/contracts";
import * as Effect from "effect/Effect";

import * as DesktopAntiVeille from "../../power/DesktopAntiVeille.ts";
import * as IpcChannels from "../channels.ts";
import * as DesktopIpc from "../DesktopIpc.ts";

/**
 * Anti-veille : le renderer annonce (compteur de tâches actives, réglage),
 * le service applique la décision et rend l'état réel du blocage.
 */
export const setAgentActivity = DesktopIpc.makeIpcMethod({
  channel: IpcChannels.SET_AGENT_ACTIVITY_CHANNEL,
  payload: DesktopAgentActivitySchema,
  result: DesktopPowerSaveBlockStateSchema,
  handler: Effect.fn("desktop.ipc.power.setAgentActivity")(function* (activity) {
    const antiVeille = yield* DesktopAntiVeille.DesktopAntiVeille;
    return yield* antiVeille.appliquer(activity);
  }),
});
