import type { DesktopAgentActivity, DesktopPowerSaveBlockState } from "@t3tools/contracts";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Ref from "effect/Ref";
import * as Semaphore from "effect/Semaphore";

import * as Electron from "electron";

/**
 * ANTI-VEILLE — le Mac ne s'endort pas tant qu'une tâche d'agent tourne.
 *
 * Le problème réel : un run de nuit lancé depuis Raptor meurt quand la
 * machine s'endort. Le remède vit ici, dans le process main, seul endroit
 * qui puisse tenir un `powerSaveBlocker` Electron. Le renderer — qui seul
 * connaît le compteur de tâches actives et le réglage — annonce ces deux
 * entrées par IPC ; ce service décide et applique.
 *
 * `prevent-app-suspension` et pas `prevent-display-sleep` : on veut que le
 * travail continue, pas que l'écran reste allumé — l'écran peut s'éteindre,
 * la machine ne doit pas se suspendre.
 */

/** Ce qu'on attend du moteur — le sous-ensemble utile d'`Electron.powerSaveBlocker`. */
export interface MoteurBlocageVeille {
  start(type: "prevent-app-suspension"): number;
  stop(id: number): boolean;
}

export type ActionAntiVeille = "demarrer" | "arreter" | "rien";

/**
 * LA décision, pure et seule : compteur de tâches actives × réglage × état
 * courant → action. Tout le comportement observable de l'anti-veille découle
 * de cette fonction — c'est elle qu'on éprouve, le service ne fait que
 * l'exécuter.
 */
export function decisionAntiVeille(input: {
  readonly tachesActives: number;
  readonly reglageActif: boolean;
  readonly blocageEnCours: boolean;
}): ActionAntiVeille {
  const doitBloquer = input.reglageActif && input.tachesActives > 0;
  if (doitBloquer && !input.blocageEnCours) return "demarrer";
  if (!doitBloquer && input.blocageEnCours) return "arreter";
  return "rien";
}

export class DesktopAntiVeille extends Context.Service<
  DesktopAntiVeille,
  {
    /**
     * Applique la décision pour l'état annoncé et rend l'état RÉEL du
     * blocage — c'est cette réponse, pas une déduction du renderer, que
     * l'indicateur d'interface affiche.
     */
    readonly appliquer: (
      activity: DesktopAgentActivity,
    ) => Effect.Effect<DesktopPowerSaveBlockState>;
  }
>()("@t3tools/desktop/power/DesktopAntiVeille") {}

export const makeAvecMoteur = (moteur: MoteurBlocageVeille) =>
  Effect.gen(function* () {
    const blocageRef = yield* Ref.make(Option.none<number>());
    // Deux annonces IPC peuvent s'entrelacer ; le mutex garantit qu'on ne
    // démarre jamais deux blocages pour un seul état.
    const mutex = yield* Semaphore.make(1);

    return DesktopAntiVeille.of({
      appliquer: (activity) =>
        mutex
          .withPermits(1)(
            Effect.gen(function* () {
              const courant = yield* Ref.get(blocageRef);
              const action = decisionAntiVeille({
                tachesActives: activity.activeTaskCount,
                reglageActif: activity.preventSleepEnabled,
                blocageEnCours: Option.isSome(courant),
              });
              switch (action) {
                case "demarrer": {
                  const id = yield* Effect.sync(() => moteur.start("prevent-app-suspension"));
                  yield* Ref.set(blocageRef, Option.some(id));
                  yield* Effect.logInfo("Anti-veille: power save blocker started.").pipe(
                    Effect.annotateLogs({ activeTaskCount: activity.activeTaskCount }),
                  );
                  return { preventingSleep: true };
                }
                case "arreter": {
                  if (Option.isSome(courant)) {
                    yield* Effect.sync(() => moteur.stop(courant.value));
                  }
                  yield* Ref.set(blocageRef, Option.none());
                  yield* Effect.logInfo("Anti-veille: power save blocker stopped.").pipe(
                    Effect.annotateLogs({
                      activeTaskCount: activity.activeTaskCount,
                      preventSleepEnabled: activity.preventSleepEnabled,
                    }),
                  );
                  return { preventingSleep: false };
                }
                case "rien":
                  return { preventingSleep: Option.isSome(courant) };
              }
            }),
          )
          .pipe(Effect.withSpan("desktop.antiVeille.appliquer")),
    });
  });

export const layer = Layer.effect(DesktopAntiVeille, makeAvecMoteur(Electron.powerSaveBlocker));
