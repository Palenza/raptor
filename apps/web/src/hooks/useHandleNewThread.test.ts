import { describe, expect, it } from "vite-plus/test";

import { modeDunNouveauFil } from "./useHandleNewThread";

/**
 * LE RÉGLAGE LE PLUS LOURD DE CONSÉQUENCES DE L'APPLICATION — ce que l'agent
 * a le droit de faire dans un fil neuf — n'était protégé par AUCUN test avant
 * le 03/08. Il n'avait même pas de page : chaque fil démarrait en
 * « full-access » (`dangerFullAccess` dans le protocole Codex) sans que
 * personne puisse changer ce départ.
 *
 * Ces trois tests sont la seule chose qui empêche le câblage de redevenir une
 * constante en dur. Le mode de panne visé n'est pas « ça ne marche pas » — le
 * jour où quelqu'un remplace le réglage par `"full-access"` pour déboguer et
 * oublie de le remettre, rien ne rougirait, et tous les fils neufs
 * repartiraient en accès total sans qu'un seul écran ne le dise.
 */
describe("le mode d'un fil neuf", () => {
  it("suit le réglage quand rien n'est reporté", () => {
    expect(modeDunNouveauFil({ reporte: null, defaut: "approval-required" })).toBe(
      "approval-required",
    );
    expect(modeDunNouveauFil({ reporte: undefined, defaut: "auto-accept-edits" })).toBe(
      "auto-accept-edits",
    );
  });

  it("garde le mode REPORTÉ d'un fil qu'on prolonge", () => {
    // Continuer un travail en gardant ses droits est plus attendu que le voir
    // retomber sur un défaut global. Le report passe donc devant.
    expect(modeDunNouveauFil({ reporte: "full-access", defaut: "approval-required" })).toBe(
      "full-access",
    );
  });

  it("ne retombe JAMAIS sur « full-access » de son propre chef", () => {
    // LE TEST QUI COMPTE. Les trois autres modes doivent survivre au passage.
    // Si un jour le réglage est court-circuité par une constante, c'est ici
    // que ça rougit — et « full-access » est précisément la valeur qu'un
    // court-circuit remettrait, puisque c'est l'ancien défaut en dur.
    for (const mode of ["approval-required", "auto-accept-edits", "auto"] as const) {
      expect(
        modeDunNouveauFil({ reporte: null, defaut: mode }),
        `un fil neuf réglé sur « ${mode} » ne doit pas repartir en accès total`,
      ).toBe(mode);
    }
  });
});
