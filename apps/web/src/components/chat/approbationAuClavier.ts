import type { KeybindingCommand, ProviderApprovalDecision } from "@t3tools/contracts";

/** Ce qu'on lit d'une cible d'événement — rien de plus n'est nécessaire. */
interface CibleDeFrappe {
  readonly tagName?: unknown;
  readonly closest?: unknown;
}

const SELECTEUR_EDITABLE = '[contenteditable]:not([contenteditable="false"])';

/**
 * La frappe appartient-elle déjà à un champ de saisie ?
 *
 * La question se pose sur la CIBLE de l'événement, jamais sur
 * `document.activeElement` : pendant un changement de focus les deux
 * divergent, et c'est la cible qui recevra le caractère.
 *
 * Volontairement écrite en canard plutôt qu'en `instanceof HTMLInputElement` :
 * les tests de `apps/web` tournent en environnement **node**, où ces classes
 * n'existent pas. Un garde qu'on ne peut pas jouer est un garde qu'on croit
 * sur parole — c'est exactement ce qu'on refuse ici. Le comportement est le
 * même dans le navigateur, sur les seuls champs `tagName`/`closest`.
 *
 * `contenteditable="false"` est exclu explicitement : l'attribut existe sur les
 * blocs NON éditables (mentions, jetons) posés à l'intérieur d'un éditeur, et
 * un `closest('[contenteditable]')` naïf les prendrait pour un champ vivant.
 */
export function laFrappeAppartientAUnChamp(cible: unknown): boolean {
  if (cible === null || typeof cible !== "object") return false;
  const element = cible as CibleDeFrappe;

  const balise = typeof element.tagName === "string" ? element.tagName.toUpperCase() : "";
  if (balise === "INPUT" || balise === "TEXTAREA") return true;

  if (typeof element.closest !== "function") return false;
  const conteneur = (element.closest as (selecteur: string) => unknown).call(
    element,
    SELECTEUR_EDITABLE,
  );
  return conteneur !== null && conteneur !== undefined;
}

/**
 * La décision d'approbation qu'une frappe déclenche, ou `null` si elle ne
 * déclenche rien.
 *
 * Fonction PURE, et volontairement méfiante : elle revérifie
 * `approbationEnAttente`, que la clause `when` du raccourci a déjà évaluée. Ce
 * n'est pas une ceinture de plus sur la même bretelle — les raccourcis sont
 * REMAPPABLES, un utilisateur peut effacer la clause `when` depuis les
 * réglages, et la commande arriverait alors sans aucune demande à répondre. Ce
 * doublon est l'endroit où l'on échoue FERMÉ, plutôt que d'envoyer une
 * décision sur un `requestId` qui n'existe pas.
 *
 * Toute sortie est une décision ENVOYÉE au fournisseur, `cancel` compris :
 * refermer une approbation sans rien dire laisserait le tour suspendu.
 */
export function decisionDapprobationAuClavier(entree: {
  commande: KeybindingCommand | null;
  approbationEnAttente: boolean;
  frappeDansUnChamp: boolean;
}): ProviderApprovalDecision | null {
  if (!entree.approbationEnAttente) return null;
  // On ne vole jamais une frappe : tant qu'un champ la reçoit, ces touches
  // n'existent pas.
  if (entree.frappeDansUnChamp) return null;

  switch (entree.commande) {
    case "approval.approveOnce":
      return "accept";
    case "approval.approveForSession":
      return "acceptForSession";
    case "approval.decline":
      return "decline";
    case "approval.cancel":
      return "cancel";
    default:
      return null;
  }
}
