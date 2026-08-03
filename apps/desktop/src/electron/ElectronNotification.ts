import type { DesktopSystemNotificationKind } from "@t3tools/contracts";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

import * as Electron from "electron";

/**
 * UN SON PAR GENRE — pour qu'on sache ce qui vient d'arriver sans lire.
 *
 * Le manque qui a coûté une journée le 01/08 : un agent attendait une
 * permission, fenêtre en arrière-plan, en silence. La notification règle la
 * visibilité ; le son DISTINCT règle le tri — depuis l'autre bout de la pièce,
 * « Basso » (l'échec système de macOS) ne s'entend pas comme « Glass ».
 *
 * Les noms sont ceux des sons système macOS (/System/Library/Sounds) —
 * Electron les accepte tels quels dans `Notification.sound`. Sur les autres
 * plateformes, l'option est ignorée sans casser la notification.
 */
export const SYSTEM_NOTIFICATION_SOUNDS: Readonly<Record<DesktopSystemNotificationKind, string>> = {
  completion: "Glass",
  permission: "Ping",
  failure: "Basso",
};

export class ElectronNotification extends Context.Service<
  ElectronNotification,
  {
    /**
     * Affiche une notification système native. Rend `false` quand l'OS ne
     * supporte pas les notifications — jamais d'exception : une notification
     * est un confort, pas un chemin critique.
     */
    readonly show: (input: {
      readonly title: string;
      readonly body: string;
      readonly kind: DesktopSystemNotificationKind;
      /**
       * Faut-il l'accompagner d'un son ? Décidé par le renderer, qui seul
       * connaît le réglage. Le genre choisit LEQUEL ; ce drapeau décide s'il
       * y en a un. Les deux axes sont indépendants : voir sans entendre est
       * le cas courant de quelqu'un qui travaille à côté d'autres gens.
       */
      readonly avecSon: boolean;
    }) => Effect.Effect<boolean>;
  }
>()("@t3tools/desktop/electron/ElectronNotification") {}

export const make = ElectronNotification.of({
  show: (input) =>
    Effect.sync(() => {
      if (!Electron.Notification.isSupported()) {
        return false;
      }
      new Electron.Notification({
        title: input.title,
        body: input.body,
        // `silent: true` est ce qui COUPE le son côté Electron ; passer une
        // chaîne vide à `sound` ne le coupe pas, macOS jouerait le son par
        // défaut. On garde donc les deux champs cohérents plutôt que d'en
        // ruser un seul.
        silent: !input.avecSon,
        ...(input.avecSon ? { sound: SYSTEM_NOTIFICATION_SOUNDS[input.kind] } : {}),
      }).show();
      return true;
    }),
});

export const layer = Layer.succeed(ElectronNotification, make);
