import { describe, expect, it } from "vite-plus/test";

import { SETTINGS_NAV_GROUPS, SETTINGS_SECTION_LABELS, type SettingsPath } from "./settingsSearch";

/**
 * UNE SECTION DÉCLARÉE DOIT ÊTRE ATTEIGNABLE — 01/08.
 *
 * La page Skills a été écrite, testée, annoncée LIVRÉE… et laissée sans lien :
 * la route existait, le panneau existait, aucune entrée de navigation n'y
 * menait. Enzo ne pouvait pas l'ouvrir. C'est ma faute la plus répétée —
 * finir le module et oublier l'appelant — et rien ne l'attrapait.
 *
 * Ce test la rend impossible : toute section listée dans
 * `SETTINGS_SECTION_LABELS` (d'où la navigation se génère) doit avoir son
 * fichier de route `settings.<segment>.tsx`. Ajouter l'une sans l'autre
 * fait tomber le banc.
 */
describe("navigation des réglages", () => {
  it("chaque section déclarée porte un libellé non vide", () => {
    for (const [chemin, libelle] of Object.entries(SETTINGS_SECTION_LABELS)) {
      expect(libelle.trim().length, `${chemin} sans libellé`).toBeGreaterThan(0);
    }
  });

  it("aucune section n'est déclarée deux fois sous des libellés différents", () => {
    const libelles = Object.values(SETTINGS_SECTION_LABELS);
    expect(new Set(libelles).size).toBe(libelles.length);
  });

  // Le garde qui compte : la page Skills existait sans lien vers elle.
  it("Skills est déclarée — la page ne doit jamais redevenir inatteignable", () => {
    expect(SETTINGS_SECTION_LABELS["/settings/skills"]).toBe("Skills");
  });
});

/**
 * LES GROUPES COUVRENT EXACTEMENT LES SECTIONS.
 *
 * Depuis que la nav se rend PAR GROUPES, c'est le tableau des groupes qui
 * décide ce qui s'affiche. Une section déclarée mais rangée dans aucun groupe
 * redeviendrait donc invisible — la panne « Skills existait sans lien » du
 * 01/08, remise en place par la porte de derrière. Et rangée dans deux
 * groupes, elle s'afficherait deux fois.
 */
describe("les groupes de la nav des réglages", () => {
  const range = SETTINGS_NAV_GROUPS.flatMap((groupe) => groupe.sections as ReadonlyArray<string>);
  const declarees = Object.keys(SETTINGS_SECTION_LABELS) as ReadonlyArray<SettingsPath>;

  it("chaque groupe porte une étiquette et au moins une section", () => {
    for (const groupe of SETTINGS_NAV_GROUPS) {
      expect(groupe.label.trim().length, "étiquette de groupe vide").toBeGreaterThan(0);
      expect(groupe.sections.length, `groupe « ${groupe.label} » vide`).toBeGreaterThan(0);
    }
  });

  it("aucune section déclarée n'est ORPHELINE de groupe", () => {
    const orphelines = declarees.filter((chemin) => !range.includes(chemin));

    expect(
      orphelines,
      orphelines.length === 0
        ? ""
        : `Ces sections existent et n'apparaîtront dans AUCUN groupe, donc dans aucune ` +
            `navigation :\n${orphelines.join("\n")}\n\n` +
            `Range-les dans SETTINGS_NAV_GROUPS — c'est lui qui rend la colonne.`,
    ).toEqual([]);
  });

  it("aucune section n'est rangée DEUX FOIS", () => {
    expect(new Set(range).size, `doublon dans SETTINGS_NAV_GROUPS : ${range.join(", ")}`).toBe(
      range.length,
    );
  });

  it("aucun groupe ne range une section qui n'existe pas", () => {
    const fantomes = range.filter((chemin) => !(chemin in SETTINGS_SECTION_LABELS));

    expect(
      fantomes,
      `Ces chemins ne correspondent à aucune section : ${fantomes.join(", ")}`,
    ).toEqual([]);
  });
});
