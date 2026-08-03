import { describe, expect, it } from "vite-plus/test";

import { aviserOuSeTaire, type EtatDAttente } from "./useNotificationsDeBureau";

/**
 * Ce qui se teste ici n'est pas « ça notifie » — c'est SURTOUT « ça se tait ».
 * Une notification de trop apprend à ignorer le canal, et le jour où elle
 * compte, personne ne regarde plus. Les silences sont les vrais gardiens.
 */
const rien = {
  approbationsEnAttente: 0,
  saisiesEnAttente: 0,
  tourEnCours: false,
  erreur: null,
};
const toutActive = { completion: true, permission: true, failure: true };
// DÉSACCORDÉ À DESSEIN des trois au-dessus : six `true` laisseraient passer
// un code qui confond les deux familles — il rendrait le bon résultat par
// coïncidence. Ici, tout mélange se voit.
const sonsMeles = { completion: false, permission: true, failure: false };
const enArrierePlan = {
  fenetreRegardee: false,
  permissionAccordee: true,
  reglages: toutActive,
      sons: sonsMeles,
};

describe("aviserOuSeTaire", () => {
  it("prévient quand une approbation arrive et que la fenêtre n'est pas regardée", () => {
    const avis = aviserOuSeTaire({
      avant: rien,
      apres: { ...rien, approbationsEnAttente: 1, saisiesEnAttente: 0 },
      ...enArrierePlan,
    });
    expect(avis?.titre).toBe("Approbation attendue");
  });

  // LE CAS QUI COMPTE LE PLUS : l'interface montre déjà la demande.
  it("se TAIT quand la fenêtre est regardée", () => {
    const avis = aviserOuSeTaire({
      avant: rien,
      apres: { ...rien, approbationsEnAttente: 1, saisiesEnAttente: 0 },
      fenetreRegardee: true,
      permissionAccordee: true,
      reglages: toutActive,
      sons: sonsMeles,
    });
    expect(avis).toBeNull();
  });

  // Sans ce garde, la moindre mise à jour d'état re-sonnerait.
  it("ne sonne pas quand le compte ne MONTE pas", () => {
    const stable = { ...rien, approbationsEnAttente: 1, saisiesEnAttente: 0 };
    expect(aviserOuSeTaire({ avant: stable, apres: stable, ...enArrierePlan })).toBeNull();
    expect(aviserOuSeTaire({ avant: stable, apres: rien, ...enArrierePlan })).toBeNull();
  });

  it("se tait sans permission accordée", () => {
    const avis = aviserOuSeTaire({
      avant: rien,
      apres: { ...rien, approbationsEnAttente: 1, saisiesEnAttente: 0 },
      fenetreRegardee: false,
      permissionAccordee: false,
      reglages: toutActive,
      sons: sonsMeles,
    });
    expect(avis).toBeNull();
  });

  it("distingue une saisie attendue d'une approbation", () => {
    const avis = aviserOuSeTaire({
      avant: rien,
      apres: { ...rien, approbationsEnAttente: 0, saisiesEnAttente: 1 },
      ...enArrierePlan,
    });
    expect(avis?.titre).toBe("Saisie attendue");
  });

  // Une approbation et une saisie montent ensemble : l'approbation prime,
  // c'est elle qui BLOQUE l'agent. Une seule notification, jamais deux.
  it("donne la priorité à l'approbation quand les deux montent", () => {
    const avis = aviserOuSeTaire({
      avant: rien,
      apres: { ...rien, approbationsEnAttente: 1, saisiesEnAttente: 1 },
      ...enArrierePlan,
    });
    expect(avis?.titre).toBe("Approbation attendue");
  });

  it("prévient à la RETOMBÉE du tour, pas pendant", () => {
    const enCours = { ...rien, tourEnCours: true };
    expect(aviserOuSeTaire({ avant: enCours, apres: rien, ...enArrierePlan })?.titre).toBe(
      "Réponse prête",
    );
    // Pendant que ça tourne : rien.
    expect(aviserOuSeTaire({ avant: rien, apres: enCours, ...enArrierePlan })).toBeNull();
  });

  // AU REPOS, `tourEnCours` est faux en PERMANENCE. Si on notifiait sur l'état
  // au lieu de la transition, ça sonnerait sans fin.
  it("reste muet au repos, tour après tour", () => {
    expect(aviserOuSeTaire({ avant: rien, apres: rien, ...enArrierePlan })).toBeNull();
  });

  it("prévient à l'APPARITION d'une erreur, et une seule fois", () => {
    const enEchec = { ...rien, erreur: "le fournisseur a coupé" };
    const avis = aviserOuSeTaire({ avant: rien, apres: enEchec, ...enArrierePlan });
    expect(avis?.titre).toBe("Tour en échec");
    expect(avis?.corps).toBe("le fournisseur a coupé");
    // L'erreur reste affichée : elle ne doit plus re-sonner.
    expect(aviserOuSeTaire({ avant: enEchec, apres: enEchec, ...enArrierePlan })).toBeNull();
  });

  // Un tour qui échoue retombe AUSSI. Sans priorité, on annoncerait « réponse
  // prête » pour un tour qui vient de planter — le pire message possible.
  it("annonce l'échec, pas la réponse prête, quand un tour plante", () => {
    const avis = aviserOuSeTaire({
      avant: { ...rien, tourEnCours: true },
      apres: { ...rien, erreur: "boum" },
      ...enArrierePlan,
    });
    expect(avis?.titre).toBe("Tour en échec");
  });

  // ── Le GENRE porté par chaque avis : c'est lui qui choisit le son ──────────
  // Le shell macOS joue un son par genre. Un avis sans genre juste — ou deux
  // familles fondues en une — rendrait les sons menteurs.
  it("étiquette chaque avis de son genre", () => {
    const genreDe = (apres: Partial<EtatDAttente>) =>
      aviserOuSeTaire({
        avant: { ...rien, tourEnCours: true },
        apres: { ...rien, ...apres },
        ...enArrierePlan,
      })?.genre;

    expect(genreDe({ approbationsEnAttente: 1, tourEnCours: true })).toBe("permission");
    expect(genreDe({ saisiesEnAttente: 1, tourEnCours: true })).toBe("permission");
    expect(genreDe({ erreur: "boum" })).toBe("failure");
    expect(genreDe({})).toBe("completion");
  });

  // ── Les trois interrupteurs des Réglages ──────────────────────────────────
  it("un genre coupé se tait", () => {
    expect(
      aviserOuSeTaire({
        avant: rien,
        apres: { ...rien, approbationsEnAttente: 1 },
        ...enArrierePlan,
        reglages: { ...toutActive, permission: false },
      }),
    ).toBeNull();
    expect(
      aviserOuSeTaire({
        avant: rien,
        apres: { ...rien, erreur: "boum" },
        ...enArrierePlan,
        reglages: { ...toutActive, failure: false },
      }),
    ).toBeNull();
    expect(
      aviserOuSeTaire({
        avant: { ...rien, tourEnCours: true },
        apres: rien,
        ...enArrierePlan,
        reglages: { ...toutActive, completion: false },
      }),
    ).toBeNull();
  });

  // Couper un genre ne doit jamais ÉTOUFFER les autres : une approbation
  // coupée laisse passer l'erreur qui monte au même instant. Sans ce garde,
  // désactiver « permission » rendrait l'app plus silencieuse que promis.
  it("un genre coupé ne couvre pas les autres", () => {
    const avis = aviserOuSeTaire({
      avant: rien,
      apres: { ...rien, approbationsEnAttente: 1, erreur: "boum" },
      ...enArrierePlan,
      reglages: { ...toutActive, permission: false },
    });
    expect(avis?.genre).toBe("failure");
  });

  it("tout coupé = silence total, même quand tout arrive à la fois", () => {
    const avis = aviserOuSeTaire({
      avant: { ...rien, tourEnCours: true },
      apres: { ...rien, approbationsEnAttente: 1, saisiesEnAttente: 1, erreur: "boum" },
      ...enArrierePlan,
      reglages: { completion: false, permission: false, failure: false },
    });
    expect(avis).toBeNull();
  });

  /**
   * LE SON EST UN AXE À PART — et ces trois tests sont la seule chose qui
   * l'empêche de redevenir décoratif.
   *
   * Éprouvé le 03/08 : avant eux, on pouvait remplacer la lecture du réglage
   * par `true` en dur et les 14 tests restaient VERTS. Un réglage qu'aucun
   * test ne regarde n'est pas un réglage, c'est une case à cocher.
   */
  describe("le son suit SON propre réglage", () => {
    // `sonsMeles` : completion OFF, permission ON, failure OFF.
    it("se tait sur un genre dont le son est coupé, sans couper l'avis", () => {
      const avis = aviserOuSeTaire({
        avant: { ...rien, tourEnCours: true },
        apres: rien,
        ...enArrierePlan,
      });
      // L'avis part — c'est l'axe « notification », qui est allumé.
      expect(avis?.genre).toBe("completion");
      // Et il est MUET — c'est l'axe « son », qui est éteint. Les deux axes
      // vivent séparément : c'est exactement le cas « voir sans entendre ».
      expect(avis?.avecSon).toBe(false);
    });

    it("sonne sur un genre dont le son est allumé", () => {
      const avis = aviserOuSeTaire({
        avant: rien,
        apres: { ...rien, approbationsEnAttente: 1 },
        ...enArrierePlan,
      });
      expect(avis?.genre).toBe("permission");
      expect(avis?.avecSon).toBe(true);
    });

    it("ne confond pas les deux familles : couper un SON n'éteint pas l'AVIS", () => {
      // Le mode de panne visé : un code qui lirait `reglages` là où il faut
      // lire `sons` (ou l'inverse). Ici les deux familles se contredisent sur
      // « failure » — avis allumé, son coupé — donc toute confusion se voit.
      const avis = aviserOuSeTaire({
        avant: rien,
        apres: { ...rien, erreur: "boum" },
        ...enArrierePlan,
        reglages: { ...toutActive, failure: true },
        sons: { ...sonsMeles, failure: false },
      });
      expect(avis?.genre).toBe("failure");
      expect(avis?.avecSon).toBe(false);
    });
  });
});
