import { assert, describe, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import { beforeEach, expect, vi } from "vite-plus/test";

const { notificationConstructorMock, notificationShowMock, isSupportedMock } = vi.hoisted(() => ({
  notificationConstructorMock: vi.fn(),
  notificationShowMock: vi.fn(),
  isSupportedMock: vi.fn(),
}));

vi.mock("electron", () => {
  class NotificationMock {
    static isSupported = isSupportedMock;
    constructor(options: unknown) {
      notificationConstructorMock(options);
    }
    show = notificationShowMock;
  }
  return { Notification: NotificationMock };
});

import * as ElectronNotification from "./ElectronNotification.ts";

describe("ElectronNotification", () => {
  beforeEach(() => {
    notificationConstructorMock.mockReset();
    notificationShowMock.mockReset();
    isSupportedMock.mockReset();
  });

  it("donne à chaque genre un son DISTINCT — c'est le contrat du tri à l'oreille", () => {
    // Deux genres qui partageraient un son redeviendraient indiscernables
    // depuis l'autre bout de la pièce — exactement la panne qu'on répare.
    const sons = Object.values(ElectronNotification.SYSTEM_NOTIFICATION_SOUNDS);
    expect(new Set(sons).size).toBe(sons.length);
    // Et chaque genre du contrat a le sien : un genre ajouté sans son
    // casserait ici avant de casser en prod.
    expect(Object.keys(ElectronNotification.SYSTEM_NOTIFICATION_SOUNDS).sort()).toEqual([
      "completion",
      "failure",
      "permission",
    ]);
  });

  it.effect("affiche la notification native avec le son de sa famille", () =>
    Effect.gen(function* () {
      isSupportedMock.mockReturnValue(true);

      const notification = yield* ElectronNotification.ElectronNotification;
      const result = yield* notification.show({
        title: "Réponse prête",
        body: "Raptor a fini de travailler.",
        kind: "completion",
        avecSon: true,
      });

      assert.equal(result, true);
      assert.deepEqual(notificationConstructorMock.mock.calls, [
        [
          {
            title: "Réponse prête",
            body: "Raptor a fini de travailler.",
            silent: false,
            sound: ElectronNotification.SYSTEM_NOTIFICATION_SOUNDS.completion,
          },
        ],
      ]);
      assert.equal(notificationShowMock.mock.calls.length, 1);
    }).pipe(Effect.provide(ElectronNotification.layer)),
  );

  it.effect("SE TAIT vraiment quand le son est coupé — et prévient quand même", () =>
    Effect.gen(function* () {
      // LA CONTRE-ÉPREUVE DE LA SÉPARATION. Sans elle, « on a séparé les sons
      // des notifications » n'est qu'une phrase : rien ne prouverait que le
      // drapeau atteint Electron.
      //
      // Deux assertions, et la seconde compte autant que la première :
      //  · `silent: true` — c'est LUI qui coupe le son côté Electron ;
      //  · AUCUNE clé `sound` — passer un nom de son avec `silent` marcherait
      //    peut-être aujourd'hui, mais c'est deux ordres contradictoires
      //    envoyés à l'OS. On n'en envoie qu'un.
      // Et la notification part quand même : couper le son ne doit jamais
      // couper l'avis.
      isSupportedMock.mockReturnValue(true);

      const notification = yield* ElectronNotification.ElectronNotification;
      const result = yield* notification.show({
        title: "Approbation attendue",
        body: "Raptor attend ton feu vert.",
        kind: "permission",
        avecSon: false,
      });

      assert.equal(result, true);
      assert.deepEqual(notificationConstructorMock.mock.calls, [
        [
          {
            title: "Approbation attendue",
            body: "Raptor attend ton feu vert.",
            silent: true,
          },
        ],
      ]);
      assert.equal(notificationShowMock.mock.calls.length, 1);
    }).pipe(Effect.provide(ElectronNotification.layer)),
  );

  it.effect("rend false sans rien construire quand l'OS ne supporte pas", () =>
    Effect.gen(function* () {
      isSupportedMock.mockReturnValue(false);

      const notification = yield* ElectronNotification.ElectronNotification;
      const result = yield* notification.show({
        title: "Tour en échec",
        body: "boum",
        kind: "failure",
        avecSon: true,
      });

      assert.equal(result, false);
      assert.equal(notificationConstructorMock.mock.calls.length, 0);
    }).pipe(Effect.provide(ElectronNotification.layer)),
  );
});
