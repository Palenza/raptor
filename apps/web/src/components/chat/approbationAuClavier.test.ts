import { describe, expect, it } from "vite-plus/test";
import { DEFAULT_RESOLVED_KEYBINDINGS } from "@t3tools/shared/keybindings";

import { resolveShortcutCommand, type ShortcutEventLike } from "../../keybindings";
import { decisionDapprobationAuClavier, laFrappeAppartientAUnChamp } from "./approbationAuClavier";

function frappe(touche: string): ShortcutEventLike {
  return { key: touche, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false };
}

function commandePour(touche: string, contexte: Record<string, boolean>) {
  return resolveShortcutCommand(frappe(touche), DEFAULT_RESOLVED_KEYBINDINGS, {
    platform: "MacIntel",
    context: contexte,
  });
}

/** Une cible d'événement minimale, comme le navigateur en fournit une. */
function cible(options: { balise?: string; conteneurEditable?: boolean } = {}) {
  return {
    tagName: options.balise ?? "DIV",
    closest: (selecteur: string) =>
      options.conteneurEditable === true && selecteur.startsWith("[contenteditable]")
        ? { tagName: "DIV" }
        : null,
  };
}

describe("laFrappeAppartientAUnChamp", () => {
  it("rend la frappe aux champs de saisie", () => {
    expect(laFrappeAppartientAUnChamp(cible({ balise: "INPUT" }))).toBe(true);
    expect(laFrappeAppartientAUnChamp(cible({ balise: "TEXTAREA" }))).toBe(true);
    expect(laFrappeAppartientAUnChamp(cible({ conteneurEditable: true }))).toBe(true);
  });

  it("laisse passer ce qui n'est pas un champ", () => {
    expect(laFrappeAppartientAUnChamp(cible({ balise: "BUTTON" }))).toBe(false);
    expect(laFrappeAppartientAUnChamp(cible())).toBe(false);
  });

  // Le composeur DÉSACTIVÉ pendant une approbation est exactement ce cas :
  // Lexical passe l'éditeur en `contenteditable="false"`. Si le sélecteur le
  // comptait comme un champ vivant, la fonctionnalité entière serait inerte au
  // moment précis où on en a besoin.
  it('ne prend pas un bloc contenteditable="false" pour un champ vivant', () => {
    const editeurDesactive = {
      tagName: "DIV",
      // Le vrai sélecteur exclut `[contenteditable="false"]`, donc le DOM ne
      // remonterait rien : on reproduit ce contrat.
      closest: () => null,
    };
    expect(laFrappeAppartientAUnChamp(editeurDesactive)).toBe(false);
  });

  it("ne casse pas sur une cible qui n'est pas un élément", () => {
    expect(laFrappeAppartientAUnChamp(null)).toBe(false);
    expect(laFrappeAppartientAUnChamp(undefined)).toBe(false);
    expect(laFrappeAppartientAUnChamp({})).toBe(false);
  });
});

describe("decisionDapprobationAuClavier", () => {
  // CAS 1 — approbation en attente, focus libre : la touche agit.
  it("agit quand une approbation attend et qu'aucun champ n'a le focus", () => {
    const agit = (commande: Parameters<typeof decisionDapprobationAuClavier>[0]["commande"]) =>
      decisionDapprobationAuClavier({
        commande,
        approbationEnAttente: true,
        frappeDansUnChamp: false,
      });

    expect(agit("approval.approveOnce")).toBe("accept");
    expect(agit("approval.approveForSession")).toBe("acceptForSession");
    expect(agit("approval.decline")).toBe("decline");
  });

  // CAS 2 — approbation en attente, mais le focus est dans un champ : inerte.
  it("reste inerte quand le focus est dans un champ", () => {
    for (const commande of [
      "approval.approveOnce",
      "approval.approveForSession",
      "approval.decline",
      "approval.cancel",
    ] as const) {
      expect(
        decisionDapprobationAuClavier({
          commande,
          approbationEnAttente: true,
          frappeDansUnChamp: true,
        }),
      ).toBeNull();
    }
  });

  // CAS 3 — aucune approbation en attente : inerte, même remappée sans `when`.
  it("reste inerte sans approbation en attente", () => {
    expect(
      decisionDapprobationAuClavier({
        commande: "approval.approveOnce",
        approbationEnAttente: false,
        frappeDansUnChamp: false,
      }),
    ).toBeNull();
  });

  // CAS 4 — Échap est une décision EXPLICITE, jamais un abandon silencieux.
  it("fait d'Échap une annulation explicite, pas une fermeture muette", () => {
    expect(
      decisionDapprobationAuClavier({
        commande: "approval.cancel",
        approbationEnAttente: true,
        frappeDansUnChamp: false,
      }),
    ).toBe("cancel");
  });

  // Le câblage lui-même : sans lui, les quatre cas ci-dessus testeraient une
  // fonction que rien n'appelle jamais avec la bonne commande.
  it("est atteinte par les raccourcis par défaut, et seulement pendant une approbation", () => {
    const enApprobation = { pendingApproval: true, terminalFocus: false };

    expect(commandePour("1", enApprobation)).toBe("approval.approveOnce");
    expect(commandePour("2", enApprobation)).toBe("approval.approveForSession");
    expect(commandePour("3", enApprobation)).toBe("approval.decline");
    expect(commandePour("Escape", enApprobation)).toBe("approval.cancel");

    // Hors approbation, ces touches nues ne sont liées à rien.
    for (const touche of ["1", "2", "3", "Escape"]) {
      expect(commandePour(touche, { pendingApproval: false })).toBeNull();
    }

    // Le terminal garde ses frappes : un « 1 » tapé dans un shell reste un « 1 ».
    expect(commandePour("1", { pendingApproval: true, terminalFocus: true })).toBeNull();
  });

  it("ignore les commandes qui ne sont pas des approbations", () => {
    expect(
      decisionDapprobationAuClavier({
        commande: "terminal.toggle",
        approbationEnAttente: true,
        frappeDansUnChamp: false,
      }),
    ).toBeNull();
    expect(
      decisionDapprobationAuClavier({
        commande: null,
        approbationEnAttente: true,
        frappeDansUnChamp: false,
      }),
    ).toBeNull();
  });
});
