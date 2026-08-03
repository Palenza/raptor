import { assert, describe, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import { expect, vi } from "vite-plus/test";

// Le module sous test importe `electron` (pour le vrai moteur du layer) ;
// dans un process de test il n'y a pas d'Electron — on ne mocke que ce que
// le module touche à l'import.
vi.mock("electron", () => ({
  powerSaveBlocker: {
    start: () => 0,
    stop: () => true,
  },
}));

import {
  decisionAntiVeille,
  makeAvecMoteur,
  type MoteurBlocageVeille,
} from "./DesktopAntiVeille.ts";

describe("decisionAntiVeille (la fonction pure)", () => {
  it("démarre le blocage quand la première tâche part et que le réglage est ON", () => {
    expect(
      decisionAntiVeille({ tachesActives: 1, reglageActif: true, blocageEnCours: false }),
    ).toBe("demarrer");
  });

  it("ne fait rien quand les tâches s'empilent sur un blocage déjà en cours", () => {
    expect(decisionAntiVeille({ tachesActives: 3, reglageActif: true, blocageEnCours: true })).toBe(
      "rien",
    );
  });

  it("arrête le blocage quand la dernière tâche se termine", () => {
    expect(decisionAntiVeille({ tachesActives: 0, reglageActif: true, blocageEnCours: true })).toBe(
      "arreter",
    );
  });

  it("arrête le blocage quand le réglage passe OFF en plein vol", () => {
    expect(
      decisionAntiVeille({ tachesActives: 2, reglageActif: false, blocageEnCours: true }),
    ).toBe("arreter");
  });

  it("ne démarre jamais quand le réglage est OFF, même avec des tâches actives", () => {
    expect(
      decisionAntiVeille({ tachesActives: 5, reglageActif: false, blocageEnCours: false }),
    ).toBe("rien");
  });

  it("reste au repos sans tâche et sans blocage", () => {
    expect(
      decisionAntiVeille({ tachesActives: 0, reglageActif: true, blocageEnCours: false }),
    ).toBe("rien");
  });
});

interface AppelMoteur {
  readonly geste: "start" | "stop";
  readonly id: number;
}

function moteurFactice(): { moteur: MoteurBlocageVeille; appels: AppelMoteur[] } {
  const appels: AppelMoteur[] = [];
  let prochainId = 41;
  return {
    appels,
    moteur: {
      start: () => {
        prochainId += 1;
        appels.push({ geste: "start", id: prochainId });
        return prochainId;
      },
      stop: (id) => {
        appels.push({ geste: "stop", id });
        return true;
      },
    },
  };
}

describe("DesktopAntiVeille (le service autour de la décision)", () => {
  it.effect("un cycle démarre → s'empile → se vide tient sur UN seul blocage", () =>
    Effect.gen(function* () {
      const { moteur, appels } = moteurFactice();
      const service = yield* makeAvecMoteur(moteur);

      const debut = yield* service.appliquer({ activeTaskCount: 1, preventSleepEnabled: true });
      const empile = yield* service.appliquer({ activeTaskCount: 3, preventSleepEnabled: true });
      const vide = yield* service.appliquer({ activeTaskCount: 0, preventSleepEnabled: true });

      assert.deepStrictEqual(debut, { preventingSleep: true });
      assert.deepStrictEqual(empile, { preventingSleep: true });
      assert.deepStrictEqual(vide, { preventingSleep: false });
      // Un start, un stop, sur le MÊME id — pas de blocage orphelin.
      assert.deepStrictEqual(appels, [
        { geste: "start", id: 42 },
        { geste: "stop", id: 42 },
      ]);
    }),
  );

  it.effect(
    "réglage OFF en plein vol : le blocage se relâche sans attendre la fin des tâches",
    () =>
      Effect.gen(function* () {
        const { moteur, appels } = moteurFactice();
        const service = yield* makeAvecMoteur(moteur);

        yield* service.appliquer({ activeTaskCount: 2, preventSleepEnabled: true });
        const coupe = yield* service.appliquer({ activeTaskCount: 2, preventSleepEnabled: false });
        // Réglage toujours OFF, tâches toujours là : rien ne redémarre.
        const apres = yield* service.appliquer({ activeTaskCount: 4, preventSleepEnabled: false });

        assert.deepStrictEqual(coupe, { preventingSleep: false });
        assert.deepStrictEqual(apres, { preventingSleep: false });
        assert.deepStrictEqual(appels, [
          { geste: "start", id: 42 },
          { geste: "stop", id: 42 },
        ]);
      }),
  );

  it.effect("réglage OFF au repos : aucun geste moteur, jamais", () =>
    Effect.gen(function* () {
      const { moteur, appels } = moteurFactice();
      const service = yield* makeAvecMoteur(moteur);

      const etat = yield* service.appliquer({ activeTaskCount: 5, preventSleepEnabled: false });

      assert.deepStrictEqual(etat, { preventingSleep: false });
      assert.deepStrictEqual(appels, []);
    }),
  );
});
