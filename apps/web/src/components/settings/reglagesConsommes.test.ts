// @effect-diagnostics nodeBuiltinImport:off - Ce garde LIT les sources du dépôt pour suivre un réglage jusqu'à son lecteur : il lui faut le disque brut.
/**
 * UN RÉGLAGE ENREGISTRÉ EST UN RÉGLAGE LU PAR QUELQU'UN.
 *
 * `reglagesVivants.chaine.test.ts` garde l'autre bout de la chaîne : qu'un
 * contrôle affiché porte bien un gestionnaire. Celui-ci garde le bout
 * d'après, et c'est un trou différent — un interrupteur peut être
 * parfaitement câblé jusqu'au disque et n'avoir, au-delà, AUCUN lecteur.
 * L'utilisateur bascule, la valeur s'écrit, se relit au démarrage, s'affiche
 * dans le bon état… et ne change rien. C'est le cosmétique le plus coûteux à
 * détecter à l'œil, parce que tout a l'air de marcher.
 *
 * Recensement du 03/08, avant d'écrire la règle : 30 réglages clients,
 * ZÉRO sans lecteur. La règle ne répare donc rien — elle empêche la
 * prochaine addition distraite. C'est le sens d'un fil-piège : il est posé
 * au-delà de là où passe tout ce qui est sain.
 */
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";

import { describe, expect, it } from "vite-plus/test";

import { racineDuDepot } from "../../racineDuDepot";

/** Où un réglage a le droit d'être LU pour compter comme consommé. */
const TERRITOIRES_DE_LECTURE = ["apps/web/src", "apps/server/src"] as const;

/**
 * Ceux qui n'ont légitimement aucun lecteur hors des réglages, AVEC la
 * raison. La liste est courte et doit le rester : chaque entrée est une
 * dette, pas une échappatoire.
 */
const SANS_LECTEUR_ASSUME: Readonly<Record<string, string>> = {
  // De l'état, pas un réglage : la liste des notifications déjà écartées.
  // Elle est écrite et relue par le même mécanisme de notification.
  dismissedProviderUpdateNotificationKeys: "état interne du bandeau de mise à jour",
};

function lireSources(dossier: string): ReadonlyArray<{ chemin: string; texte: string }> {
  const sorties: Array<{ chemin: string; texte: string }> = [];
  const parcourir = (courant: string) => {
    for (const entree of NodeFS.readdirSync(courant, { withFileTypes: true })) {
      const chemin = NodePath.join(courant, entree.name);
      if (entree.isDirectory()) {
        parcourir(chemin);
        continue;
      }
      if (!/\.(ts|tsx)$/.test(entree.name)) continue;
      if (entree.name.includes(".test.") || entree.name.includes(".browser.")) continue;
      sorties.push({ chemin, texte: NodeFS.readFileSync(chemin, "utf-8") });
    }
  };
  parcourir(dossier);
  return sorties;
}

/** Les clés déclarées par un schéma de réglages, dans l'ordre du fichier. */
function clesDuSchema(source: string, nom: string): ReadonlyArray<string> {
  const debut = source.indexOf(`export const ${nom} = Schema.Struct({`);
  if (debut === -1) throw new Error(`Schéma ${nom} introuvable — le garde ne mesure plus rien.`);
  const fin = source.indexOf("\n});", debut);
  const bloc = source.slice(debut, fin);
  return [...bloc.matchAll(/^ {2}([a-zA-Z][a-zA-Z0-9]*):/gm)].map((m) => m[1] ?? "");
}

describe("aucun réglage n'est écrit pour rien", () => {
  const racine = racineDuDepot();
  const contrat = NodeFS.readFileSync(
    NodePath.join(racine, "packages/contracts/src/settings.ts"),
    "utf-8",
  );
  const cles = clesDuSchema(contrat, "ClientSettingsSchema");
  const sources = TERRITOIRES_DE_LECTURE.flatMap((dossier) =>
    lireSources(NodePath.join(racine, dossier)),
  );

  it("le garde mesure bien QUELQUE CHOSE — sinon il est vert pour rien", () => {
    // Le mode de panne d'un garde qui lit des fichiers : l'extraction casse,
    // la liste devient vide, et le test passe au vert en ne vérifiant rien.
    // Ce plancher est un fil-piège sur le GARDE lui-même. Mesuré : 30 clés.
    expect(cles.length).toBeGreaterThanOrEqual(25);
    expect(sources.length).toBeGreaterThanOrEqual(300);
  });

  it("chaque réglage a au moins un lecteur HORS de la page Réglages", () => {
    const orphelins: string[] = [];

    for (const cle of cles) {
      if (SANS_LECTEUR_ASSUME[cle] !== undefined) continue;

      const lecteurs = sources.filter(({ chemin, texte }) => {
        // Le panneau qui l'ÉDITE ne compte pas : sinon tout réglage se
        // prouverait lui-même, et le garde serait tautologique.
        if (chemin.includes(`${NodePath.sep}components${NodePath.sep}settings${NodePath.sep}`)) {
          return false;
        }
        // Le contrat le DÉCLARE, il ne le consomme pas.
        if (chemin.includes(`${NodePath.sep}contracts${NodePath.sep}`)) return false;
        // Frontière de jeton des deux côtés : « sidebarV2Enabled » ne doit
        // pas être prouvé par « sidebarV2EnabledLegacy », et une sous-chaîne
        // rendrait ce garde bien plus indulgent qu'il n'en a l'air.
        return new RegExp(`\\b${cle}\\b`).test(texte);
      });

      if (lecteurs.length === 0) orphelins.push(cle);
    }

    expect(
      orphelins,
      `Ces réglages s'enregistrent et personne ne les lit — l'utilisateur bascule, ` +
        `la valeur s'écrit, et rien ne change :\n  ${orphelins.join("\n  ")}\n` +
        `Brancher le lecteur, ou déclarer la raison dans SANS_LECTEUR_ASSUME.`,
    ).toEqual([]);
  });

  it("l'échappatoire ne couvre que des clés qui EXISTENT encore", () => {
    // Une exception qui survit à la disparition de son réglage est une
    // permission dormante : elle couvrira un jour une clé homonyme qui, elle,
    // sera bien un oubli.
    const fantomes = Object.keys(SANS_LECTEUR_ASSUME).filter((cle) => !cles.includes(cle));
    expect(fantomes).toEqual([]);
  });
});
