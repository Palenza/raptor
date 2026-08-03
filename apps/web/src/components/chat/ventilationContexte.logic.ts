import type { ContexteEntree, ThreadContextBreakdown } from "@t3tools/contracts";

import type { CleDeLangue } from "../../langue";

/**
 * LA VENTILATION DU CONTEXTE, PRÊTE À AFFICHER — module PUR.
 *
 * ── Ce qu'il calcule, et ce qu'il refuse de calculer ──────────────────────
 *
 * Les jetons viennent du moteur et ne sont jamais retouchés. La seule chose
 * qu'on dérive ici, c'est la PART de chaque poste — et une part n'a de sens
 * qu'avec son dénominateur.
 *
 * Le moteur rend bien un `percentage` dans sa grille de carrés, mais on ne
 * peut pas prouver depuis l'application s'il désigne la part du POSTE ou
 * celle de la CELLULE. Reprendre un nombre dont on ne sait pas ce qu'il
 * mesure, c'est afficher un fait qu'on n'a pas. On calcule donc la nôtre, sur
 * un dénominateur qu'on connaît : la somme des postes qui occupent vraiment
 * la fenêtre.
 *
 * Ce total ressort dans le résultat, et l'écran le montre à côté des parts.
 * C'est ce qui empêche la mine : le jour où le moteur cesse d'émettre le
 * poste « espace libre », la somme cesse d'être la fenêtre entière — les
 * parts changent de sens, mais le lecteur voit le dénominateur changer avec
 * elles. Un pourcentage seul aurait menti en silence.
 *
 * ── Le différé ────────────────────────────────────────────────────────────
 *
 * Un poste DIFFÉRÉ est déclaré mais pas chargé : son poids dit ce qu'il
 * coûterait, il n'occupe rien. Il n'entre donc ni dans le total ni dans la
 * barre, et sa part vaut `null` — pas zéro. Zéro se lit « négligeable »,
 * `null` se lit « sans objet », et l'écran rend un tiret.
 */

export interface PosteAffiche {
  /** Le nom brut du moteur — clé React ET clé de traduction. */
  readonly cle: string;
  readonly jetons: number;
  /** Part du total ventilé, en %. `null` pour un poste différé. */
  readonly part: number | null;
  readonly differe: boolean;
  /** Rang parmi les postes chargés — c'est lui qui donne la teinte. */
  readonly rang: number;
}

export interface GroupeAffiche {
  readonly cle: string;
  readonly jetons: number;
  readonly nombre: number;
  readonly entrees: readonly ContexteEntree[];
  /** Entrées écartées par le plafond — affichées, jamais tues. */
  readonly ecartees: number;
}

export interface VentilationAffichee {
  readonly postes: readonly PosteAffiche[];
  readonly groupes: readonly GroupeAffiche[];
  /** Le dénominateur des parts — affiché, jamais implicite. */
  readonly total: number;
}

/**
 * Les postes que le moteur nomme, et qu'on sait donc traduire.
 *
 * Cette table est un DICTIONNAIRE, pas un filtre : un poste absent d'ici
 * s'affiche sous son nom brut. Le moteur peut en ajouter demain — il
 * apparaîtra en anglais, ce qui est laid et honnête. L'écarter serait cacher
 * des jetons qui occupent réellement la fenêtre.
 */
const POSTE_TRADUIT: Readonly<Record<string, CleDeLangue>> = {
  messages: "contexte.poste.messages",
  "memory files": "contexte.poste.memoire",
  "system tools": "contexte.poste.outils-systeme",
  skills: "contexte.poste.competences",
  "mcp tools": "contexte.poste.outils-mcp",
  "system prompt": "contexte.poste.invite-systeme",
  "custom agents": "contexte.poste.agents",
  "free space": "contexte.poste.libre",
  "mcp tools (deferred)": "contexte.poste.outils-mcp-differes",
  "system tools (deferred)": "contexte.poste.outils-systeme-differes",
};

/** Les groupes, eux, portent une clé que NOUS émettons — jamais de repli brut. */
const GROUPE_TRADUIT: Readonly<Record<string, CleDeLangue>> = {
  mcp: "contexte.groupe.mcp",
  memoire: "contexte.groupe.memoire",
  agents: "contexte.groupe.agents",
  competences: "contexte.groupe.competences",
};

/** La clé de traduction d'un poste, ou `null` s'il faut afficher son nom brut. */
export function cleDePoste(nom: string): CleDeLangue | null {
  return POSTE_TRADUIT[nom.trim().toLowerCase()] ?? null;
}

export function cleDeGroupe(cle: string): CleDeLangue | null {
  return GROUPE_TRADUIT[cle.trim().toLowerCase()] ?? null;
}

/** Le plus lourd d'abord ; le différé après, quel que soit son poids. */
function ordonner(
  a: { jetons: number; differe: boolean },
  b: { jetons: number; differe: boolean },
) {
  if (a.differe !== b.differe) return a.differe ? 1 : -1;
  return b.jetons - a.jetons;
}

export function presenterVentilation(
  breakdown: ThreadContextBreakdown | null | undefined,
): VentilationAffichee | null {
  if (!breakdown) return null;

  const postesBruts = breakdown.postes
    .filter((poste) => poste.jetons > 0)
    .map((poste) => ({ cle: poste.nom, jetons: poste.jetons, differe: poste.differe === true }));

  // Le total ne compte QUE le chargé : additionner le différé gonflerait le
  // dénominateur d'un poids qui n'occupe rien, et écraserait toutes les parts.
  const total = postesBruts.reduce((somme, poste) => somme + (poste.differe ? 0 : poste.jetons), 0);

  let rang = 0;
  const postes = [...postesBruts].sort(ordonner).map((poste) => ({
    cle: poste.cle,
    jetons: poste.jetons,
    differe: poste.differe,
    // Diviser par zéro rendrait l'infini ou NaN, et un « ∞ % » à l'écran est
    // pire que pas de pourcentage du tout : on se tait.
    part: poste.differe || total <= 0 ? null : (poste.jetons / total) * 100,
    rang: poste.differe ? -1 : rang++,
  }));

  const groupes = breakdown.groupes
    .filter((groupe) => groupe.jetons > 0 && groupe.nombre > 0)
    .map((groupe) => ({
      cle: groupe.nom,
      jetons: groupe.jetons,
      nombre: groupe.nombre,
      entrees: [...(groupe.entrees ?? [])]
        .filter((entree) => entree.jetons > 0)
        .sort((a, b) => b.jetons - a.jetons),
      ecartees: groupe.ecartees ?? 0,
    }))
    .sort((a, b) => b.jetons - a.jetons);

  if (postes.length === 0 && groupes.length === 0) return null;
  return { postes, groupes, total };
}

/**
 * Les segments de la barre — le chargé seulement, dans l'ordre des postes.
 *
 * Une barre est une promesse de proportion : y glisser un poste différé
 * ferait dépasser 100 % sans qu'aucun nombre affiché ne le dise.
 */
export function segmentsDeBarre(
  ventilation: VentilationAffichee | null,
): ReadonlyArray<{ readonly cle: string; readonly largeur: number; readonly rang: number }> {
  if (!ventilation || ventilation.total <= 0) return [];
  return ventilation.postes
    .filter((poste) => !poste.differe && poste.part !== null)
    .map((poste) => ({ cle: poste.cle, largeur: poste.part ?? 0, rang: poste.rang }));
}
