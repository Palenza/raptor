import type { ServerProvider } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import { etatDeRotation, phraseDeRotation } from "./rotationPossible.logic";

const compte = (driver: string, instanceId: string, enabled = true): ServerProvider =>
  ({ driver, instanceId, enabled, displayName: undefined }) as unknown as ServerProvider;

describe("etatDeRotation", () => {
  it("un seul compte : aucune rotation possible", () => {
    // La règle fondatrice — on ne rotationne pas sur un seul compte.
    const etat = etatDeRotation([compte("claudeAgent", "a")]);
    expect(etat.possible).toBe(false);
    expect(etat.solitaires).toEqual([{ driver: "claudeAgent", nom: "claudeAgent", comptes: 1 }]);
  });

  it("deux comptes du MÊME fournisseur : rotation possible", () => {
    const etat = etatDeRotation([compte("claudeAgent", "a"), compte("claudeAgent", "b")]);
    expect(etat.possible).toBe(true);
    expect(etat.relayables[0]?.comptes).toBe(2);
  });

  it("deux comptes de fournisseurs DIFFÉRENTS : toujours aucune rotation", () => {
    // Le faux positif le plus démoralisant. `relaisDecision` ne considère que
    // « les comptes du même driver » : un tour mort sur Claude ne repart
    // jamais sur Codex. Compter deux comptes sans regarder leur fournisseur
    // promettrait un relais qui ne se déclenche jamais.
    const etat = etatDeRotation([compte("claudeAgent", "a"), compte("codex", "b")]);
    expect(etat.possible).toBe(false);
    expect(etat.solitaires).toHaveLength(2);
  });

  it("un compte DÉSACTIVÉ ne compte pas", () => {
    // Il ne relaiera rien : le compter promettrait un relais que le moteur ne
    // tentera jamais.
    const etat = etatDeRotation([compte("claudeAgent", "a"), compte("claudeAgent", "b", false)]);
    expect(etat.possible).toBe(false);
  });

  it("mélange : Claude relaie, Codex non", () => {
    const etat = etatDeRotation([
      compte("claudeAgent", "a"),
      compte("claudeAgent", "b"),
      compte("claudeAgent", "c"),
      compte("codex", "d"),
    ]);
    expect(etat.possible).toBe(true);
    expect(etat.relayables).toEqual([{ driver: "claudeAgent", nom: "claudeAgent", comptes: 3 }]);
    expect(etat.solitaires).toEqual([{ driver: "codex", nom: "codex", comptes: 1 }]);
  });

  it("aucun compte : rien du tout", () => {
    expect(etatDeRotation([])).toEqual({ possible: false, relayables: [], solitaires: [] });
  });

  it("classe du plus fourni au moins fourni", () => {
    const etat = etatDeRotation([
      compte("codex", "a"),
      compte("codex", "b"),
      compte("claudeAgent", "c"),
      compte("claudeAgent", "d"),
      compte("claudeAgent", "e"),
    ]);
    expect(etat.relayables.map((p) => p.driver)).toEqual(["claudeAgent", "codex"]);
  });
});

describe("phraseDeRotation", () => {
  it("sans aucun compte, ne dit rien — pas de bruit sur un écran vide", () => {
    expect(phraseDeRotation(etatDeRotation([]))).toBeNull();
  });

  it("un seul compte : nomme le geste EXACT qui débloque", () => {
    // « Ajoutez un compte » serait faux : ajouter un compte d'un AUTRE
    // fournisseur ne change rien. La phrase doit dire « du même ».
    const phrase = phraseDeRotation(etatDeRotation([compte("claudeAgent", "a")]));
    expect(phrase?.ton).toBe("inactif");
    expect(phrase?.detail).toContain("SAME provider");
    expect(phrase?.detail).toContain("claudeAgent");
  });

  it("deux comptes : annonce le relais et le compte", () => {
    const phrase = phraseDeRotation(
      etatDeRotation([compte("claudeAgent", "a"), compte("claudeAgent", "b")]),
    );
    expect(phrase?.ton).toBe("actif");
    expect(phrase?.detail).toContain("2 accounts");
  });

  it("mélange : dit AUSSI ce qui ne relaiera pas", () => {
    // Annoncer « rotation active » sans nommer le fournisseur qui reste seul
    // laisserait croire que tout est couvert.
    const phrase = phraseDeRotation(
      etatDeRotation([
        compte("claudeAgent", "a"),
        compte("claudeAgent", "b"),
        compte("codex", "c"),
      ]),
    );
    expect(phrase?.ton).toBe("actif");
    expect(phrase?.detail).toContain("codex");
    expect(phrase?.detail).toContain("no relay on that side");
  });

  it("accorde ses phrases quand plusieurs fournisseurs restent seuls", () => {
    const phrase = phraseDeRotation(
      etatDeRotation([
        compte("claudeAgent", "a"),
        compte("claudeAgent", "b"),
        compte("codex", "c"),
        compte("cursor", "d"),
      ]),
    );
    expect(phrase?.detail).toContain("have a single account");
  });
});
