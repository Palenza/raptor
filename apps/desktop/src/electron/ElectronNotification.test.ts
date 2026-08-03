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
      });

      assert.equal(result, true);
      assert.deepEqual(notificationConstructorMock.mock.calls, [
        [
          {
            title: "Réponse prête",
            body: "Raptor a fini de travailler.",
            sound: ElectronNotification.SYSTEM_NOTIFICATION_SOUNDS.completion,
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
      });

      assert.equal(result, false);
      assert.equal(notificationConstructorMock.mock.calls.length, 0);
    }).pipe(Effect.provide(ElectronNotification.layer)),
  );
});
