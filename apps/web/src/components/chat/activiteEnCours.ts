import type { TurnId } from "@t3tools/contracts";
import { REASONING_ACTIVITY_KIND } from "@t3tools/contracts";
import type { WorkLogEntry } from "../../session-logic";
import { normalizeCompactToolLabel } from "./MessagesTimeline.logic";

/**
 * CE QUE L'AGENT EST EN TRAIN DE FAIRE, en trois mots.
 *
 * « Working » tout court dit qu'il se passe quelque chose, jamais QUOI : lire,
 * lancer les tests, ou attendre un outil se ressemblent tous vus de la barre
 * latérale. Le fil, lui, sait déjà : chaque entrée de travail porte son titre
 * d'outil, et la réflexion du modèle porte son intitulé. On ne fabrique donc
 * aucune donnée neuve — on remonte celle qui existe d'un cran, là où l'œil
 * l'attend.
 *
 * Le mode de panne qu'on affronte ici est le LIBELLÉ PÉRIMÉ : la ligne
 * survivrait au tour qui l'a produite et raconterait, en toute confiance, un
 * travail terminé depuis une minute. D'où les deux verrous ci-dessous — tour
 * réglé, tour actif — qui préfèrent TAIRE le libellé plutôt que d'en montrer
 * un faux. Sans libellé, l'appelant retombe sur « Working » : moins précis,
 * jamais mensonger.
 */

/** Le libellé tient sur une ligne, à côté de « Working ». */
export const LIBELLE_ACTIVITE_MAX = 60;

/**
 * Combien d'entrées on remonte avant d'abandonner. L'activité courante est la
 * DERNIÈRE — au-delà de quelques lignes, on ne parle plus de maintenant.
 */
const PROFONDEUR_DE_RECHERCHE = 12;

/**
 * Le titre d'une entrée de travail, tel que le fil l'affiche déjà.
 *
 * Vit ici et pas dans le composant : la ligne d'état et la barre latérale
 * doivent nommer un outil EXACTEMENT comme le fil le nomme. Deux dériveurs,
 * c'est deux vérités qui divergent au premier renommage.
 */
export function toolWorkEntryHeading(workEntry: Pick<WorkLogEntry, "label" | "toolTitle">): string {
  if (!workEntry.toolTitle) {
    return capitalizePhrase(normalizeCompactToolLabel(workEntry.label));
  }
  return capitalizePhrase(normalizeCompactToolLabel(workEntry.toolTitle));
}

export function capitalizePhrase(value: string): string {
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    return value;
  }
  return `${trimmed.charAt(0).toUpperCase()}${trimmed.slice(1)}`;
}

/**
 * Le libellé de l'activité en cours, ou `null` quand on ne peut pas le PROUVER.
 *
 * `settled` : le tour est réglé, il n'y a plus d'activité courante.
 * `activeTurnId` : l'identifiant du tour en vol. Une entrée d'un AUTRE tour ne
 * décrit pas ce qui se passe maintenant ; sans tour en vol, aucune entrée n'est
 * éligible.
 */
export function resolveLibelleActivite(input: {
  entries: readonly WorkLogEntry[];
  settled: boolean;
  activeTurnId: TurnId | null;
}): string | null {
  if (input.settled || input.activeTurnId === null) {
    return null;
  }
  const { entries } = input;
  const plancher = Math.max(0, entries.length - PROFONDEUR_DE_RECHERCHE);
  for (let index = entries.length - 1; index >= plancher; index -= 1) {
    const entry = entries[index];
    if (!entry || entry.turnId !== input.activeTurnId) {
      continue;
    }
    const libelle = libelleDeLEntree(entry);
    if (libelle !== null) {
      return libelle;
    }
  }
  return null;
}

/** « Working · Reading Sidebar.logic.ts » — ou « Working » seul, faute de libellé. */
export function formatWorkingStatusLabel(libelle: string | null): string {
  return libelle === null || libelle.length === 0 ? "Working" : `Working · ${libelle}`;
}

function libelleDeLEntree(entry: WorkLogEntry): string | null {
  if (entry.sourceActivityKind === REASONING_ACTIVITY_KIND) {
    return titreDeRaisonnement(entry.detail);
  }
  return nettoyerLibelle(toolWorkEntryHeading(entry));
}

/**
 * L'intitulé que le modèle donne lui-même à sa réflexion.
 *
 * Le texte arrive en markdown et commence, chez les fournisseurs qui les
 * émettent, par un titre en gras : « **Reading the config**\n\nI need to… ».
 * On prend donc la première ligne non vide, et son gras SEUL quand elle en
 * ouvre un. Un gras attrapé n'importe où dans le texte donnerait des morceaux
 * de phrase (« I should **not** do X » → « not ») : on ne le cherche qu'en
 * tête de ligne.
 */
function titreDeRaisonnement(detail: string | undefined): string | null {
  if (detail === undefined) {
    return null;
  }
  const premiereLigne = detail.split("\n").find((ligne) => ligne.trim().length > 0);
  if (premiereLigne === undefined) {
    return null;
  }
  const gras = /^\s*(?:[-*+]\s+|#+\s+)?\*\*(.+?)\*\*/.exec(premiereLigne);
  return nettoyerLibelle(gras?.[1] ?? premiereLigne);
}

/** Markdown de tête retiré, espaces resserrés, longueur bornée. */
function nettoyerLibelle(texte: string): string | null {
  const nettoye = texte
    .replace(/^\s*(?:[-*+]\s+|#+\s+|>\s+)/, "")
    .replace(/\*\*/g, "")
    .replace(/`/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return nettoye.length === 0 ? null : tronquerLibelle(nettoye);
}

function tronquerLibelle(texte: string): string {
  if (texte.length <= LIBELLE_ACTIVITE_MAX) {
    return texte;
  }
  const coupe = texte.slice(0, LIBELLE_ACTIVITE_MAX - 1);
  const dernierEspace = coupe.lastIndexOf(" ");
  // On ne coupe au mot que si le mot est proche du bord : sinon un seul mot
  // très long ramènerait le libellé à trois lettres.
  const base = dernierEspace >= LIBELLE_ACTIVITE_MAX - 20 ? coupe.slice(0, dernierEspace) : coupe;
  return `${base.trimEnd()}…`;
}
