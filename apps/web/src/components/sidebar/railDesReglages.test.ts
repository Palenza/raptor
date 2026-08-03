import { describe, expect, it } from "vite-plus/test";

import {
  ATELIER_PAR_DEFAUT,
  consignesDeDepliage,
  empreinteSaine,
  estUnCheminDeReglages,
  MEMOIRE_AU_DEPART,
  REGLAGES_PAR_DEFAUT,
  versLAtelier,
  versLesReglages,
  type EmpreinteDuRail,
} from "./railDesReglages";

const ATELIER: EmpreinteDuRail = {
  chemin: "/env-1/fil-42",
  defilement: 318,
  groupesDeplies: ["projet-a", "projet-c"],
};

describe("reconnaître une page de réglages", () => {
  it("reconnaît la racine et ses sections", () => {
    expect(estUnCheminDeReglages("/settings")).toBe(true);
    expect(estUnCheminDeReglages("/settings/general")).toBe(true);
    expect(estUnCheminDeReglages("/settings/tableau-local")).toBe(true);
  });

  it("ne se laisse PAS avoir par une sous-chaîne", () => {
    // La classe d'erreur qui écrit quelque chose de faux : la fausse
    // ACCEPTATION. `/settingsauce` prendrait le rail pour un rail de réglages,
    // « Back to workspace » n'irait nulle part, et rien ne le dirait.
    expect(estUnCheminDeReglages("/settingsauce")).toBe(false);
    expect(estUnCheminDeReglages("/settings-old/general")).toBe(false);
    expect(estUnCheminDeReglages("/")).toBe(false);
    expect(estUnCheminDeReglages("/env-1/fil-42")).toBe(false);
  });
});

describe("mémoriser puis restaurer — l'aller-retour rend TOUT", () => {
  it("rend l'empreinte à l'identique : fil, défilement, dépliage", () => {
    // LE TEST QUI PORTE LA DEMANDE. Trois choses meurent quand le rail change
    // de contenu ; l'aller-retour doit rendre les trois, pas deux.
    const aller = versLesReglages(MEMOIRE_AU_DEPART, ATELIER);
    const retour = versLAtelier(aller.memoire, aller.cible);

    expect(retour.cible).toEqual(ATELIER);
  });

  it("la première bascule ouvre General, les suivantes rouvrent la dernière section", () => {
    const aller = versLesReglages(MEMOIRE_AU_DEPART, ATELIER);
    expect(aller.cible).toBe(REGLAGES_PAR_DEFAUT);

    // On navigue DANS les réglages, puis on repart à l'atelier : la section
    // quittée devient celle qu'on rouvrira.
    const retour = versLAtelier(aller.memoire, "/settings/voice");
    expect(retour.memoire.section).toBe("/settings/voice");

    expect(versLesReglages(retour.memoire, ATELIER).cible).toBe("/settings/voice");
  });

  it("sans rien de mémorisé, on retombe sur la racine — jamais dans le vide", () => {
    const retour = versLAtelier(MEMOIRE_AU_DEPART, "/settings/general");

    expect(retour.cible.chemin).toBe(ATELIER_PAR_DEFAUT);
    expect(retour.cible.defilement).toBe(0);
    expect(retour.cible.groupesDeplies).toEqual([]);
  });
});

describe("les deux refus qui empêchent la sortie de disparaître", () => {
  it("une bascule depuis les réglages ne RECOUVRE pas l'atelier retenu", () => {
    // Le cas réel : double clic sur la molette, ou raccourci pressé pendant
    // que la route change. Si `/settings/...` s'écrivait comme atelier,
    // « Back to workspace » ramènerait aux réglages — un cul-de-sac muet.
    const aller = versLesReglages(MEMOIRE_AU_DEPART, ATELIER);
    const encore = versLesReglages(aller.memoire, {
      chemin: "/settings/appearance",
      defilement: 999,
      groupesDeplies: ["parasite"],
    });

    expect(encore.memoire.atelier).toEqual(ATELIER);
    expect(versLAtelier(encore.memoire, "/settings/appearance").cible).toEqual(ATELIER);
  });

  it("un chemin qui n'est pas une section ne devient pas la section retenue", () => {
    const aller = versLesReglages(MEMOIRE_AU_DEPART, ATELIER);
    const retour = versLAtelier(aller.memoire, "/env-1/fil-42");

    expect(retour.memoire.section).toBe(REGLAGES_PAR_DEFAUT);
  });
});

describe("une empreinte bornée — un nombre réinjecté dans le DOM ne saute pas", () => {
  it("un défilement fractionnaire, négatif ou absurde devient un entier ≥ 0", () => {
    expect(empreinteSaine({ ...ATELIER, defilement: 318.6 }).defilement).toBe(319);
    expect(empreinteSaine({ ...ATELIER, defilement: -12 }).defilement).toBe(0);
    expect(empreinteSaine({ ...ATELIER, defilement: Number.NaN }).defilement).toBe(0);
    expect(empreinteSaine({ ...ATELIER, defilement: Number.POSITIVE_INFINITY }).defilement).toBe(0);
  });

  it("les groupes perdent doublons et vides, et gardent leur ordre", () => {
    expect(
      empreinteSaine({ ...ATELIER, groupesDeplies: ["b", "  ", "a", "b", " a "] }).groupesDeplies,
    ).toEqual(["b", "a"]);
  });

  it("un chemin vide retombe sur la racine plutôt que sur nulle part", () => {
    expect(empreinteSaine({ ...ATELIER, chemin: "   " }).chemin).toBe(ATELIER_PAR_DEFAUT);
  });
});

describe("refaire le dépliage sans écraser les défauts", () => {
  it("déplie les retenus et replie ce que le registre connaît en trop", () => {
    const { aDeplier, aReplier } = consignesDeDepliage(["a", "c"], ["a", "b", "c", "d"]);

    expect(aDeplier).toEqual(["a", "c"]);
    expect(aReplier).toEqual(["b", "d"]);
  });

  it("ne touche JAMAIS un identifiant que le registre ignore", () => {
    // Un projet absent du registre suit la valeur par DÉFAUT. Le replier
    // d'office inventerait un état que l'utilisateur n'a jamais posé — et
    // replierait, au retour, des projets qui n'avaient jamais été touchés.
    const { aReplier } = consignesDeDepliage(["a"], ["a", "b"]);

    expect(aReplier).toEqual(["b"]);
    expect(aReplier).not.toContain("jamais-vu");
  });

  it("rien de retenu, rien de connu : aucune écriture", () => {
    const { aDeplier, aReplier } = consignesDeDepliage([], []);

    expect(aDeplier).toEqual([]);
    expect(aReplier).toEqual([]);
  });
});
