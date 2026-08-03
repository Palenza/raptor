/**
 * LA MÉMOIRE DU RAIL — ce qu'on retient en partant aux réglages, ce qu'on
 * refait en revenant.
 *
 * La barre latérale ne s'efface pas au profit d'une page : elle CHANGE DE
 * CONTENU, au même endroit et à la même largeur, puis redevient ce qu'elle
 * était. « Redevient ce qu'elle était » est la partie qui coûte, parce que
 * trois choses meurent quand le contenu du rail est remplacé :
 *
 *   · le FIL sélectionné — c'est la route, et la route a bougé ;
 *   · le DÉFILEMENT — le conteneur qui le portait a été démonté ;
 *   · le DÉPLIAGE des projets — préservé aujourd'hui par le magasin persisté,
 *     mais « préservé par construction » est exactement le genre de garantie
 *     qui pourrit sans un rouge. On la rend donc EXPLICITE.
 *
 * Tout ce qui décide vit ici, en fonctions pures, pour que le contrat se
 * prouve sans DOM ni routeur : `versLesReglages` mémorise, `versLAtelier`
 * restitue, et le test exige que l'aller-retour rende l'empreinte à
 * l'identique.
 *
 * Ce que ce module NE fait pas : lire le DOM, naviguer, écrire dans un
 * magasin. Ça, c'est `useBasculeDuRail`, qui l'appelle.
 */

/** Là où l'on retombe quand rien n'a encore été mémorisé. */
export const ATELIER_PAR_DEFAUT = "/";

/** La section de réglages qu'ouvre la toute première bascule. */
export const REGLAGES_PAR_DEFAUT = "/settings/general";

/** L'état du rail de travail, tel qu'il faut le retrouver. */
export interface EmpreinteDuRail {
  /** La route exacte — donc le fil sélectionné. */
  readonly chemin: string;
  /** Le défilement du contenu, en pixels depuis le haut. */
  readonly defilement: number;
  /** Les identifiants des groupes DÉPLIÉS au moment de la bascule. */
  readonly groupesDeplies: ReadonlyArray<string>;
}

/** Les deux moitiés de la bascule : d'où l'on vient, où l'on retourne. */
export interface MemoireDuRail {
  readonly atelier: EmpreinteDuRail;
  /** La section de réglages qu'on rouvrira au prochain clic sur la molette. */
  readonly section: string;
}

export const EMPREINTE_AU_DEPART: EmpreinteDuRail = {
  chemin: ATELIER_PAR_DEFAUT,
  defilement: 0,
  groupesDeplies: [],
};

export const MEMOIRE_AU_DEPART: MemoireDuRail = {
  atelier: EMPREINTE_AU_DEPART,
  section: REGLAGES_PAR_DEFAUT,
};

/**
 * Le rail affiche-t-il les réglages ?
 *
 * FRONTIÈRE DE SEGMENT, jamais sous-chaîne : `/settingsauce` n'est pas une
 * page de réglages, et un `startsWith("/settings")` nu le prendrait pour
 * telle. C'est la même classe d'erreur que « z9 » ⊂ « Z90 » — une fausse
 * acceptation, donc celle qui écrit quelque chose de faux.
 */
export function estUnCheminDeReglages(chemin: string): boolean {
  return chemin === "/settings" || chemin.startsWith("/settings/");
}

/**
 * Un défilement utilisable.
 *
 * `scrollTop` rend des fractionnaires sur écran dense, et un conteneur démonté
 * peut rendre `NaN`. Un nombre qu'on réinjecte tel quel dans le DOM sans le
 * borner est une mine : il ne casse rien, il fait juste sauter la colonne.
 */
function defilementSain(valeur: number): number {
  if (!Number.isFinite(valeur) || valeur <= 0) return 0;
  return Math.round(valeur);
}

/** Des identifiants sans doublon ni vide — l'ordre d'apparition est gardé. */
function groupesSains(ids: ReadonlyArray<string>): ReadonlyArray<string> {
  const vus = new Set<string>();
  const sortie: string[] = [];
  for (const id of ids) {
    const propre = id.trim();
    if (propre.length === 0 || vus.has(propre)) continue;
    vus.add(propre);
    sortie.push(propre);
  }
  return sortie;
}

/** Une empreinte bornée, prête à survivre à l'aller-retour. */
export function empreinteSaine(empreinte: EmpreinteDuRail): EmpreinteDuRail {
  return {
    chemin: empreinte.chemin.trim().length === 0 ? ATELIER_PAR_DEFAUT : empreinte.chemin,
    defilement: defilementSain(empreinte.defilement),
    groupesDeplies: groupesSains(empreinte.groupesDeplies),
  };
}

/**
 * On part vers les réglages : on RETIENT l'atelier et on dit où atterrir.
 *
 * Le refus qui compte : si le chemin courant est DÉJÀ une page de réglages, on
 * ne recouvre pas la mémoire. Sans ça, une bascule déclenchée deux fois — un
 * double clic, un raccourci pendant que la route change — mémoriserait
 * `/settings/...` comme atelier, et « Back to workspace » ramènerait aux
 * réglages. La sortie n'existerait plus, et rien ne le dirait.
 */
export function versLesReglages(
  memoire: MemoireDuRail,
  atelier: EmpreinteDuRail,
): { readonly memoire: MemoireDuRail; readonly cible: string } {
  const retenu = estUnCheminDeReglages(atelier.chemin) ? memoire.atelier : empreinteSaine(atelier);

  return {
    memoire: { atelier: retenu, section: memoire.section },
    cible: memoire.section,
  };
}

/**
 * On revient à l'atelier : on retient la SECTION quittée et on rend l'empreinte.
 *
 * Symétrique du refus ci-dessus : une section qui n'en est pas une ne remplace
 * pas celle qu'on gardait, sinon la molette rouvrirait un jour sur un fil de
 * discussion.
 */
export function versLAtelier(
  memoire: MemoireDuRail,
  sectionCourante: string,
): { readonly memoire: MemoireDuRail; readonly cible: EmpreinteDuRail } {
  const section = estUnCheminDeReglages(sectionCourante) ? sectionCourante : memoire.section;

  return {
    memoire: { atelier: memoire.atelier, section },
    cible: memoire.atelier,
  };
}

/**
 * Le dépliage à REFAIRE, en deux listes.
 *
 * L'état de dépliage est un registre partiel : un projet absent du registre
 * suit la valeur par défaut. On ne peut donc pas « tout replier puis déplier
 * les retenus » — ça écraserait les défauts. On ne touche qu'aux identifiants
 * que le registre CONNAÎT déjà, plus ceux qu'on a retenus.
 */
export function consignesDeDepliage(
  deplies: ReadonlyArray<string>,
  connus: ReadonlyArray<string>,
): { readonly aDeplier: ReadonlyArray<string>; readonly aReplier: ReadonlyArray<string> } {
  const voulus = new Set(groupesSains(deplies));

  return {
    aDeplier: [...voulus],
    aReplier: groupesSains(connus).filter((id) => !voulus.has(id)),
  };
}
