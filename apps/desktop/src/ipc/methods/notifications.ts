import { DesktopSystemNotificationInputSchema } from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

import * as ElectronNotification from "../../electron/ElectronNotification.ts";
import * as IpcChannels from "../channels.ts";
import * as DesktopIpc from "../DesktopIpc.ts";

/**
 * Le rendu DÉCIDE (quel évènement, app regardée ou non — la règle vit et se
 * teste dans `useNotificationsDeBureau.ts`) ; le main AFFICHE. Ce canal ne
 * porte donc aucune logique : il traduit un avis déjà arbitré en notification
 * native, avec le son de sa famille.
 */
export const showSystemNotification = DesktopIpc.makeIpcMethod({
  channel: IpcChannels.SHOW_SYSTEM_NOTIFICATION_CHANNEL,
  payload: DesktopSystemNotificationInputSchema,
  result: Schema.Boolean,
  handler: Effect.fn("desktop.ipc.notifications.showSystemNotification")(function* (input) {
    const notification = yield* ElectronNotification.ElectronNotification;
    return yield* notification.show({
      title: input.title,
      body: input.body,
      kind: input.kind,
      avecSon: input.avecSon,
    });
  }),
});
