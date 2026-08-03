// @effect-diagnostics nodeBuiltinImport:off - Ce garde LIT les sources des deux barres : disque brut, pas de couche Effect.
/**
 * LA BASCULE EN PLACE, ET SON CÂBLAGE — qui doit survivre aux fusions.
 *
 * `railDesReglages.test.ts` prouve la DÉCISION : mémoriser puis restaurer rend
 * bien le fil, le défilement et le dépliage. Il ne peut rien dire du câblage,
 * et c'est le câblage qui disparaît : `Sidebar.tsx` et `SidebarV2.tsx` font
 * 3 500 lignes chacun et la synchro nocturne les réécrit. Un conflit résolu à
 * la va-vite remettrait le pied DANS la branche « atelier », ou rendrait aux
 * réglages leur page à part — et la mémoire, intacte, ne servirait plus à
 * rien. Aucun rouge ne le dirait : les deux moitiés compilent séparément.
 *
 * Ce garde lit donc les sources et exige les quatre points qui FONT la
 * bascule. Il ne juge pas l'apparence — ça, ce sont les yeux d'Enzo.
 */
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";

import { describe, expect, it } from "vite-plus/test";

import { racineDuDepot } from "../../racineDuDepot.ts";
import { MARQUEUR_CONTENU_ATELIER } from "./useBasculeDuRail";

const lire = (chemin: string) =>
  NodeFS.readFileSync(NodePath.join(racineDuDepot(), chemin), "utf8");

/**
 * La source SANS ses blocs de commentaire.
 *
 * Trouvé en écrivant ce garde, et c'est le mode de panne qu'il faut retenir :
 * il accusait le commentaire qui EXPLIQUE la ligne supprimée. Un détecteur qui
 * lit la prose autant que le code interdit d'écrire pourquoi on a changé —
 * autrement dit il punit la seule chose qu'on veut encourager.
 *
 * On ne retire QUE les blocs `/* … *\/` : couper aux `//` avalerait la fin des
 * lignes qui contiennent une URL, et un test d'ABSENCE qui lit moins que le
 * fichier passe au vert sans avoir rien vu.
 */
const sansCommentaires = (source: string) => source.replace(/\/\*[\s\S]*?\*\//g, "");

const BARRES = [
  "apps/web/src/components/Sidebar.tsx",
  "apps/web/src/components/SidebarV2.tsx",
] as const;

const AGENCEMENT = "apps/web/src/components/AppSidebarLayout.tsx";
const PIED = "apps/web/src/components/sidebar/SidebarChrome.tsx";
const COMPTE = "apps/web/src/components/sidebar/PiedDuCompte.tsx";

describe("le rail change de contenu — il ne cède pas la place", () => {
  it("les deux barres portent elles-mêmes la nav des réglages", () => {
    // Sans ça, une seule des deux l'aurait, et l'agencement devrait de nouveau
    // troquer une barre pour l'autre — ce qui tue tout l'état au passage.
    for (const barre of BARRES) {
      expect(lire(barre), barre).toContain("<SettingsSidebarNav pathname={pathname} />");
    }
  });

  it("l'agencement ne TROQUE plus une barre pour l'autre sur /settings", () => {
    // La condition exacte qui mordait : `sidebarV2Enabled && !isOnSettings`.
    // Elle démontait la v2 à l'entrée dans les réglages et la remontait à la
    // sortie — état perdu des deux côtés, quoi qu'on ait mémorisé.
    const brut = lire(AGENCEMENT);
    const code = sansCommentaires(brut);

    // Plancher : sans lui, un dépouillement cassé rendrait une chaîne vide et
    // le test d'absence ci-dessous passerait au vert sans avoir rien lu.
    expect(code.length, "le dépouillement a tout mangé").toBeGreaterThan(brut.length / 2);
    expect(code).toMatch(/const useSidebarV2 = sidebarV2Enabled;/u);
    expect(/sidebarV2Enabled\s*&&\s*!isOnSettings/u.test(code)).toBe(false);
  });

  it("le pied est rendu HORS de la branche, dans les deux barres", () => {
    // `enReglages={isOnSettings}` prouve les deux choses d'un coup : le pied
    // est rendu quel que soit l'état (sinon la prop n'aurait pas de sens), et
    // il SAIT dans quel état il est.
    for (const barre of BARRES) {
      expect(lire(barre), barre).toContain("<SidebarChromeFooter enReglages={isOnSettings} />");
    }
  });

  it("la ligne du compte est le DERNIER enfant du pied", () => {
    // « Le pied ne bouge pas » se joue ici : le pied est ancré en bas de
    // colonne, donc seul le dernier enfant occupe un pixel stable. Rendue plus
    // haut, la ligne du compte remonterait dès qu'une pastille apparaît.
    const source = lire(PIED);
    const compte = source.lastIndexOf("<PiedDuCompte />");
    const fermeture = source.lastIndexOf("</SidebarFooter>");

    expect(compte, "PiedDuCompte n'est plus rendu dans le pied").toBeGreaterThan(0);
    expect(compte, "PiedDuCompte doit être le dernier enfant de SidebarFooter").toBeLessThan(
      fermeture,
    );
    // Rien d'autre entre les deux qu'un commentaire et des blancs.
    expect(source.slice(compte + "<PiedDuCompte />".length, fermeture).trim()).toBe("");
  });

  it("le contenu de l'atelier porte le repère du défilement", () => {
    // Sans lui, `lireLeRail` ne trouve pas le conteneur : le retour marche
    // toujours, mais il remonte en haut de la colonne. Une dégradation muette.
    for (const barre of BARRES) {
      expect(lire(barre), barre).toContain(`[MARQUEUR_CONTENU_ATELIER]`);
    }
    expect(MARQUEUR_CONTENU_ATELIER).toBe("data-rail-atelier");
  });

  it("la molette est un INTERRUPTEUR, et elle se nomme", () => {
    const source = lire(COMPTE);
    expect(source).toContain("aria-pressed={enReglages}");
    expect(source).toContain(`aria-label="Settings"`);
  });

  it("« Back to workspace » ouvre la porte en TÊTE de la nav", () => {
    const nav = lire("apps/web/src/components/settings/SettingsSidebarNav.tsx");
    expect(nav).toContain("Back to workspace");
    // Et par la MÊME bascule que la molette : un `history.back()` rendrait la
    // main à l'historique du navigateur, donc pas forcément au fil quitté.
    expect(nav).toContain("revenirALAtelier");
    expect(/window\.history\.back\(\)/u.test(sansCommentaires(nav))).toBe(false);
  });
});

describe("la langue n'a qu'UNE source de vérité", () => {
  it("le menu du compte écrit dans le magasin de l'écran General", () => {
    expect(lire(COMPTE)).toMatch(/useLangueStore\(/u);
    expect(lire("apps/web/src/components/settings/SettingsPanels.tsx")).toMatch(
      /useLangueStore\(/u,
    );
  });

  it("il n'existe qu'UN magasin de langue dans toute l'app web", () => {
    // Le bug qu'on refuse : un second magasin « langue du menu ». Les deux
    // écrans afficheraient des valeurs différentes sans qu'aucun ait tort, et
    // c'est la classe la plus coûteuse à débusquer.
    const racine = racineDuDepot();
    const porteurs: string[] = [];

    const descendre = (dossier: string) => {
      for (const entree of NodeFS.readdirSync(dossier, { withFileTypes: true })) {
        const chemin = NodePath.join(dossier, entree.name);
        if (entree.isDirectory()) {
          if (entree.name === "node_modules" || entree.name.startsWith(".")) continue;
          descendre(chemin);
          continue;
        }
        if (!/\.tsx?$/.test(entree.name) || entree.name.includes(".test.")) continue;
        const contenu = NodeFS.readFileSync(chemin, "utf8");
        // Le NOM du stockage persisté : c'est lui qui matérialise une source.
        if (contenu.includes(`name: "raptor-langue"`)) {
          porteurs.push(chemin.slice(racine.length + 1));
        }
      }
    };
    descendre(NodePath.join(racine, "apps/web/src"));

    expect(
      porteurs,
      `La langue doit vivre dans UN seul module. Trouvée dans :\n${porteurs.join("\n")}`,
    ).toEqual(["apps/web/src/langue.ts"]);
  });
});
