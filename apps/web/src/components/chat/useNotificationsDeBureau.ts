import type { DesktopSystemNotificationKind } from "@t3tools/contracts";
import { useEffect, useRef } from "react";

import { getClientSettings } from "../../hooks/useSettings";

/**
 * PRÉVENIR QUAND LA FENÊTRE N'EST PAS REGARDÉE — et seulement là.
 *
 * Le manque qui a coûté une journée entière le 01/08 : Enzo est resté bloqué
 * des heures sur des demandes d'approbation, fenêtre en arrière-plan, sans que
 * rien ne le prévienne. L'agent attendait, lui attendait l'agent.
 *
 * La taxonomie n'est PAS inventée ici : `packages/contracts/src/relay.ts` la
 * porte déjà (`notifyOnApproval`, `notifyOnInput`, `notifyOnCompletion`,
 * `notifyOnFailure`) — mais elle ne servait qu'au relais push mobile. On câble
 * la même sur la surface de BUREAU plutôt que d'en créer une seconde : deux
 * taxonomies pour la même chose divergent en silence.
 *
 * Deux étages, deux métiers : ce module DÉCIDE (quel évènement, quel genre,
 * silence ou pas — pur, testé sans app) ; le shell desktop AFFICHE (notification
 * macOS native avec un son par genre, via `desktopBridge.showSystemNotification`).
 * Hors du shell, la Notification web reste le repli.
 */

export type EtatDAttente = {
  readonly approbationsEnAttente: number;
  readonly saisiesEnAttente: number;
  /** Un tour est en train de tourner. Sa RETOMBÉE (vrai → faux) est ce qui
   * signale « réponse prête » — pas le fait d'être à l'arrêt, sinon on
   * notifierait au repos. */
  readonly tourEnCours: boolean;
  /** L'erreur du fil, s'il y en a une. C'est son APPARITION qui alerte. */
  readonly erreur: string | null;
};

/** Les trois interrupteurs des Réglages — « permission » couvre approbation ET
 * saisie : les deux formes d'un agent bloqué sur toi. */
export type ReglagesDAvis = {
  readonly completion: boolean;
  readonly permission: boolean;
  readonly failure: boolean;
};

/**
 * Les trois interrupteurs de SON, sur les mêmes genres.
 *
 * Deux axes, pas un : « je veux le voir sans l'entendre » est le cas courant
 * quand on travaille à côté d'autres gens, et la première version (03/08
 * matin) le rendait impossible en câblant le son dans la notification.
 */
export type ReglagesDeSon = {
  readonly completion: boolean;
  readonly permission: boolean;
  readonly failure: boolean;
};


export type AvisDeBureau = {
  readonly genre: DesktopSystemNotificationKind;
  readonly titre: string;
  readonly corps: string;
  /**
   * Le son fait partie de l'AVIS, pas de sa livraison.
   *
   * Première version : la livraison relisait les réglages pour décider du
   * son. Éprouvé le 03/08 en coupant le fil exprès — les 14 tests restaient
   * VERTS. Rien ne protégeait le câblage, parce que la décision vivait hors
   * de la seule fonction que les tests regardent.
   *
   * En le remontant ici, le débranchement n'est plus possible : il n'y a plus
   * rien à débrancher. Tout ce qui s'observe sort de `aviserOuSeTaire`.
   */
  readonly avecSon: boolean;
};

/**
 * LA DÉCISION, isolée du React pour être testable sans monter de composant —
 * comme `session-logic.ts` et `composer-logic.ts`. Ce qui compte ici n'est pas
 * « ça notifie » mais « ça se TAIT » : une notification de trop apprend à
 * ignorer le canal, et le jour où elle compte, personne ne regarde plus.
 *
 * Quatre silences, chacun délibéré :
 *  · fenêtre regardée → l'interface montre DÉJÀ la demande, doubler est du bruit ;
 *  · pas de montée du compte → un re-rendu ne crée aucune attente nouvelle ;
 *  · permission non accordée → on ne la redemande JAMAIS de force, une
 *    demande surgie en plein travail est l'interruption qu'on veut supprimer ;
 *  · interrupteur éteint → un genre coupé se tait, mais ne COUVRE pas les
 *    autres : couper « terminé » ne doit jamais étouffer une erreur.
 */
export function aviserOuSeTaire(input: {
  readonly avant: EtatDAttente;
  readonly apres: EtatDAttente;
  readonly fenetreRegardee: boolean;
  readonly permissionAccordee: boolean;
  readonly reglages: ReglagesDAvis;
  readonly sons: ReglagesDeSon;
}): AvisDeBureau | null {
  if (input.fenetreRegardee || !input.permissionAccordee) return null;
  // L'ORDRE EST UN CHOIX, pas un hasard : ce qui BLOQUE l'agent passe devant ce
  // qui informe. Un tour qui attend ton feu vert ne repartira jamais seul ; un
  // tour fini, lui, a déjà rendu son travail. Et jamais deux avis d'un coup —
  // deux notifications simultanées, c'est la moitié qui ne sera pas lue.
  if (input.reglages.permission) {
    if (input.apres.approbationsEnAttente > input.avant.approbationsEnAttente) {
      return {
        genre: "permission",
        titre: "Approbation attendue",
        corps: "Raptor attend ton feu vert pour continuer.",
        avecSon: input.sons.permission,
      };
    }
    if (input.apres.saisiesEnAttente > input.avant.saisiesEnAttente) {
      return {
        genre: "permission",
        titre: "Saisie attendue",
        corps: "Raptor a besoin d'une réponse de ta part.",
        avecSon: input.sons.permission,
      };
    }
  }
  // APPARITION de l'erreur, pas sa présence : sans ça, une erreur affichée
  // re-sonnerait à chaque re-rendu tant qu'elle reste à l'écran.
  if (input.reglages.failure && input.avant.erreur === null && input.apres.erreur !== null) {
    return {
      genre: "failure",
      titre: "Tour en échec",
      corps: input.apres.erreur,
      avecSon: input.sons.failure,
    };
  }
  // RETOMBÉE du tour, pas son arrêt : au repos, `tourEnCours` est faux en
  // permanence — notifier là-dessus sonnerait sans fin.
  if (input.reglages.completion && input.avant.tourEnCours && !input.apres.tourEnCours) {
    return {
      genre: "completion",
      titre: "Réponse prête",
      corps: "Raptor a fini de travailler.",
      avecSon: input.sons.completion,
    };
  }
  return null;
}

/** `document.hidden` couvre la fenêtre masquée ; `hasFocus()` couvre celle qui
 * est visible mais DERRIÈRE une autre app — le cas réel d'Enzo, qui travaille
 * dans le navigateur pendant que l'agent tourne. */
const fenetreRegardee = (): boolean => !document.hidden && document.hasFocus();

/** Le pont desktop, si ce rendu vit dans le shell Electron ET que le shell
 * connaît déjà ce canal — un shell plus vieux que le web retombe sur la
 * Notification du navigateur au lieu de planter. */
const pontSysteme = () =>
  typeof window === "undefined" ? undefined : window.desktopBridge?.showSystemNotification;

/** Dans le shell, l'OS n'exige aucune permission ; sur le web, elle se lit. */
const permissionAccordee = (): boolean =>
  pontSysteme() !== undefined ||
  (typeof Notification !== "undefined" && Notification.permission === "granted");

const reglagesCourants = (): ReglagesDAvis => {
  const settings = getClientSettings();
  return {
    completion: settings.systemNotifyOnCompletion,
    permission: settings.systemNotifyOnPermission,
    failure: settings.systemNotifyOnFailure,
  };
};

const sonsCourants = (): ReglagesDeSon => {
  const settings = getClientSettings();
  return {
    completion: settings.systemSoundOnCompletion,
    permission: settings.systemSoundOnPermission,
    failure: settings.systemSoundOnFailure,
  };
};

/** Livre un avis déjà arbitré : natif (son distinct par genre, s'il est
 * demandé) dans le shell, Notification web sinon. Ne lève jamais — confort,
 * pas chemin critique. */
function livrerAvisDeBureau(avis: AvisDeBureau): void {
  // Aucune décision ici : l'avis arrive déjà arbitré, son compris. C'est ce
  // qui rend le câblage indébranchable — il n'y a plus de fil à couper.
  const montrer = pontSysteme();
  if (montrer !== undefined) {
    void montrer({
      kind: avis.genre,
      title: avis.titre,
      body: avis.corps,
      avecSon: avis.avecSon,
    }).catch(() => {
      // Un pont qui échoue ne doit JAMAIS casser la session.
    });
    return;
  }
  try {
    // `silent` est le seul levier de son côté web ; le fichier sonore n'y est
    // pas réglable, contrairement au natif.
    new Notification(avis.titre, {
      body: avis.corps,
      tag: "t3code-attente",
      silent: !avis.avecSon,
    });
  } catch {
    // Une notification qui échoue ne doit JAMAIS casser la session : c'est
    // un confort, pas un chemin critique.
  }
}

/**
 * LE BOUTON D'ESSAI des Réglages passe par ici : même chemin de livraison que
 * les vrais évènements, sans en attendre un. Il court-circuite exprès la garde
 * « fenêtre regardée » — on appuie forcément l'app au premier plan — et c'est
 * ce qui en fait une preuve : si l'essai sonne, le câblage entier est vivant.
 *
 * Rend `false` quand rien n'est parti (permission refusée, OS sans support) —
 * l'appelant explique alors pourquoi au lieu de laisser un bouton muet.
 */
export async function envoyerNotificationDEssai(): Promise<boolean> {
  // L'essai suit le réglage de son de son genre, il ne le contourne pas : un
  // essai qui sonnerait alors que le son est coupé prouverait un câblage que
  // l'utilisateur ne vivra jamais.
  const avis: AvisDeBureau = {
    genre: "completion",
    titre: "Notification d'essai",
    corps: "Le canal fonctionne : Raptor te préviendra ici.",
    avecSon: sonsCourants().completion,
  };
  const montrer = pontSysteme();
  if (montrer !== undefined) {
    return montrer({
      kind: avis.genre,
      title: avis.titre,
      body: avis.corps,
      avecSon: avis.avecSon,
    }).catch(() => false);
  }
  if (typeof Notification === "undefined") return false;
  // Sur le web, la demande de permission vit ICI — sous le clic, jamais en
  // plein travail : une demande surgie sans geste est l'interruption même
  // qu'on veut supprimer.
  const permission =
    Notification.permission === "granted" ? "granted" : await Notification.requestPermission();
  if (permission !== "granted") return false;
  try {
    new Notification(avis.titre, { body: avis.corps, tag: "t3code-attente" });
    return true;
  } catch {
    return false;
  }
}

export function useNotificationsDeBureau(etat: EtatDAttente): void {
  const precedent = useRef<EtatDAttente>(etat);

  useEffect(() => {
    const avis = aviserOuSeTaire({
      avant: precedent.current,
      apres: etat,
      fenetreRegardee: fenetreRegardee(),
      permissionAccordee: permissionAccordee(),
      // Lus à l'instant de la décision, pas à l'abonnement : le snapshot
      // client est déjà tenu à jour par useSettings, et un interrupteur
      // basculé doit agir sur l'évènement SUIVANT sans re-câbler l'effet.
      reglages: reglagesCourants(),
      sons: sonsCourants(),
    });
    precedent.current = etat;
    if (avis === null) return;
    livrerAvisDeBureau(avis);
  }, [etat]);
}
