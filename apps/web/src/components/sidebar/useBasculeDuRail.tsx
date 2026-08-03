import { useCallback, useLayoutEffect } from "react";
import { useLocation, useNavigate } from "@tanstack/react-router";
import { create } from "zustand";

import { useUiStateStore } from "../../uiStateStore";
import {
  consignesDeDepliage,
  estUnCheminDeReglages,
  MEMOIRE_AU_DEPART,
  versLAtelier,
  versLesReglages,
  type EmpreinteDuRail,
  type MemoireDuRail,
} from "./railDesReglages";

/**
 * LA BASCULE DU RAIL — la molette du pied, câblée.
 *
 * Ce fichier ne DÉCIDE rien : toutes les règles vivent dans
 * `railDesReglages.ts`, en fonctions pures et sous test. Ici on ne fait que
 * les trois gestes que le navigateur exige — lire le défilement, écrire le
 * défilement, changer de route — et tenir la mémoire entre les deux.
 *
 * LA ROUTE RESTE LA SOURCE UNIQUE de « suis-je dans les réglages ». Un
 * booléen de plus dans un magasin se désynchroniserait au premier retour
 * arrière du navigateur, et on aurait deux vérités pour un seul état.
 */

/**
 * Le CONTENU du rail de travail — celui dont on retient le défilement.
 *
 * Marqué explicitement plutôt que retrouvé par sa position : la barre existe
 * en trois formes (bureau, tiroir mobile, aperçu au bord) et son conteneur
 * change de forme dans chacune. Un sélecteur qui suppose la structure marche
 * jusqu'au jour où elle bouge, et échoue alors en silence.
 */
export const MARQUEUR_CONTENU_ATELIER = "data-rail-atelier";

interface EtatDeLaBascule {
  readonly memoire: MemoireDuRail;
  /** L'empreinte qui attend d'être REPOSÉE sur le rail, une fois remonté. */
  readonly aRestaurer: EmpreinteDuRail | null;
  readonly retenir: (memoire: MemoireDuRail) => void;
  readonly demanderLaRestauration: (empreinte: EmpreinteDuRail | null) => void;
}

const useBasculeStore = create<EtatDeLaBascule>((set) => ({
  memoire: MEMOIRE_AU_DEPART,
  aRestaurer: null,
  retenir: (memoire) => set({ memoire }),
  demanderLaRestauration: (aRestaurer) => set({ aRestaurer }),
}));

function viewportDuRail(): HTMLElement | null {
  const contenu = document.querySelector<HTMLElement>(
    `[data-slot=sidebar-content][${MARQUEUR_CONTENU_ATELIER}]`,
  );
  return contenu?.closest<HTMLElement>("[data-slot=scroll-area-viewport]") ?? null;
}

/** Ce que le rail montre À CET INSTANT — lu, jamais supposé. */
function lireLeRail(chemin: string): EmpreinteDuRail {
  const viewport = viewportDuRail();
  if (viewport === null) {
    // A7 : une limite atteignable est une limite qu'on doit VOIR. Le retour
    // marchera quand même (le fil est retrouvé, le dépliage aussi), mais le
    // défilement repartira du haut — et c'est précisément le genre de
    // dégradation qu'on découvre trois semaines plus tard sans savoir pourquoi.
    console.error(
      `Rail : conteneur de défilement introuvable ` +
        `([data-slot=sidebar-content][${MARQUEUR_CONTENU_ATELIER}] sous un ` +
        `[data-slot=scroll-area-viewport]). Le retour depuis les réglages ` +
        `remontera en haut de la colonne.`,
    );
  }

  const expansion = useUiStateStore.getState().projectExpandedById;

  return {
    chemin,
    defilement: viewport?.scrollTop ?? 0,
    groupesDeplies: Object.entries(expansion)
      .filter(([, deplie]) => deplie)
      .map(([id]) => id),
  };
}

/** Repose l'empreinte sur le rail remonté. Rend `false` s'il n'est pas encore là. */
function reposerLEmpreinte(empreinte: EmpreinteDuRail): boolean {
  const { setProjectExpanded, projectExpandedById } = useUiStateStore.getState();
  const { aDeplier, aReplier } = consignesDeDepliage(
    empreinte.groupesDeplies,
    Object.keys(projectExpandedById),
  );
  if (aDeplier.length > 0) setProjectExpanded(aDeplier, true);
  if (aReplier.length > 0) setProjectExpanded(aReplier, false);

  const viewport = viewportDuRail();
  if (viewport === null) return false;
  viewport.scrollTop = empreinte.defilement;
  // Le rail peut être plus court qu'au départ — un projet replié entre-temps,
  // une liste encore en train de se remplir. On ne ment pas sur le résultat :
  // c'est ce qui permet la seconde tentative plutôt qu'un abandon silencieux.
  return empreinte.defilement === 0 || viewport.scrollTop > 0;
}

/**
 * La molette : un INTERRUPTEUR, pas un lien.
 *
 * Elle ne s'appuie sur aucun état à elle — `enReglages` se lit sur la route.
 */
export function useBasculeDuRail(): {
  readonly enReglages: boolean;
  readonly basculer: () => void;
  readonly ouvrirLesReglages: () => void;
  readonly revenirALAtelier: () => void;
} {
  const navigate = useNavigate();
  const chemin = useLocation({ select: (emplacement) => emplacement.pathname });
  const enReglages = estUnCheminDeReglages(chemin);

  const ouvrirLesReglages = useCallback(() => {
    const { memoire, retenir } = useBasculeStore.getState();
    const { memoire: suivante, cible } = versLesReglages(memoire, lireLeRail(chemin));
    retenir(suivante);
    void navigate({ to: cible });
  }, [chemin, navigate]);

  const revenirALAtelier = useCallback(() => {
    const { memoire, retenir, demanderLaRestauration } = useBasculeStore.getState();
    const { memoire: suivante, cible } = versLAtelier(memoire, chemin);
    retenir(suivante);
    demanderLaRestauration(cible);
    void navigate({ to: cible.chemin });
  }, [chemin, navigate]);

  const basculer = useCallback(() => {
    if (enReglages) revenirALAtelier();
    else ouvrirLesReglages();
  }, [enReglages, ouvrirLesReglages, revenirALAtelier]);

  return { enReglages, basculer, ouvrirLesReglages, revenirALAtelier };
}

/**
 * Repose l'empreinte dès que le rail de travail est remonté.
 *
 * Monté À CÔTÉ du contenu de l'atelier, donc il n'existe que lorsque ce
 * contenu existe. Une seconde tentative différée couvre le cas où la colonne
 * n'a pas encore sa hauteur finale au premier passage de mise en page —
 * bornée à DEUX essais, parce qu'une boucle « jusqu'à ce que ça marche » est
 * une mine : elle tourne pour toujours le jour où ça ne marche plus.
 */
export function RestaurationDuRail(): null {
  const aRestaurer = useBasculeStore((etat) => etat.aRestaurer);

  useLayoutEffect(() => {
    if (aRestaurer === null) return;

    const { demanderLaRestauration } = useBasculeStore.getState();
    if (reposerLEmpreinte(aRestaurer)) {
      demanderLaRestauration(null);
      return;
    }

    // Pas de `requestAnimationFrame` : une fenêtre cachée ne le tire pas, et
    // la restauration resterait en attente jusqu'au retour au premier plan.
    const secondEssai = window.setTimeout(() => {
      reposerLEmpreinte(aRestaurer);
      demanderLaRestauration(null);
    }, 0);

    return () => window.clearTimeout(secondEssai);
  }, [aRestaurer]);

  return null;
}
