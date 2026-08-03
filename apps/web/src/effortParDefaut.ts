/**
 * L'EFFORT DE RAISONNEMENT D'UN FIL NEUF — le réglage, et son application.
 *
 * ── Où vit l'effort aujourd'hui ──────────────────────────────────────────
 *
 * Nulle part globalement : il vit PAR FIL, dans les `options` de la sélection
 * de modèle (`ModelSelection.options`, un tableau `{ id, value }`). Le
 * composeur l'affiche via `buildTraitsTriggerDisplay` — c'est lui qui écrit
 * « Max · 1M ». Un fil neuf hérite donc de l'effort du fil qu'on regardait
 * (report) ou du dernier utilisé (état « sticky » du brouillon).
 *
 * Conséquence : personne ne pouvait DÉCIDER où démarrent ses fils. On pouvait
 * seulement dériver, fil après fil, sans jamais revenir au point de départ
 * qu'on voulait. C'est le trou que ce module ferme.
 *
 * ── Ce qu'on ne fait PAS : inventer des niveaux ───────────────────────────
 *
 * Les niveaux n'appartiennent pas à Raptor. Codex les tient de son
 * `model/list` (`none`, `minimal`, `low`, `medium`, `high`, `xhigh`, `max`,
 * `ultra`), Claude les déclare modèle par modèle (jusqu'à `ultracode` et
 * `ultrathink`), Cursor les reçoit de son ACP. Une liste écrite en dur ici
 * promettrait des niveaux que le modèle installé n'offre pas — exactement le
 * genre de contrôle décoratif que les gardes de ce dépôt refusent.
 *
 * On DÉRIVE donc la liste des modèles réellement installés, et on n'applique
 * la valeur qu'aux modèles qui la déclarent. Un modèle qui ne connaît pas
 * « max » garde son propre défaut, en silence et sans mentir.
 *
 * ── Quel descripteur est « l'effort » ────────────────────────────────────
 *
 * Le PREMIER descripteur de type `select` du modèle. Ce n'est pas une
 * convention inventée pour l'occasion : c'est déjà la définition que suit le
 * composeur (`TraitsPicker`, `primarySelectDescriptor = selectDescriptors[0]`)
 * pour décider quelle valeur s'affiche en tête de son étiquette. Se caler
 * dessus garantit que le réglage pilote CE QU'ON VOIT, et qu'un fournisseur
 * qui nomme son option `reasoningEffort`, `effort` ou `reasoning` est traité
 * pareil sans liste d'identifiants à tenir à jour.
 */
import type {
  ModelSelection,
  ProviderOptionDescriptor,
  ProviderOptionSelection,
  ServerProviderModel,
} from "@t3tools/contracts";
import { getProviderOptionCurrentValue } from "@t3tools/shared/model";

/** La valeur qui veut dire « ne touche à rien » — le défaut du contrat. */
export const EFFORT_REPORTE = "";

/** Un niveau proposé par au moins un modèle installé. */
export interface NiveauDEffort {
  readonly id: string;
  readonly label: string;
}

/** Le descripteur qui porte l'effort, ou `null` si le modèle n'en a pas. */
export function descripteurDEffort(
  descripteurs: ReadonlyArray<ProviderOptionDescriptor> | null | undefined,
): Extract<ProviderOptionDescriptor, { type: "select" }> | null {
  return (
    (descripteurs ?? []).find(
      (descripteur): descripteur is Extract<ProviderOptionDescriptor, { type: "select" }> =>
        descripteur.type === "select",
    ) ?? null
  );
}

/**
 * Les niveaux réellement DÉCLARÉS par les modèles installés, sans doublon.
 *
 * L'ordre est celui de la première apparition : il suit le catalogue du
 * fournisseur, qui range déjà ses niveaux du plus léger au plus lourd. Trier
 * nous-mêmes supposerait connaître leur poids relatif — on ne le connaît pas,
 * et deviner l'ordre est le premier pas vers inventer la liste.
 *
 * Zéro modèle installé ⇒ liste vide. L'écran le DIT au lieu d'afficher un
 * choix vide qui ressemblerait à une panne.
 */
export function niveauxDEffortDeclares(
  modeles: ReadonlyArray<ServerProviderModel>,
): ReadonlyArray<NiveauDEffort> {
  const parId = new Map<string, NiveauDEffort>();
  for (const modele of modeles) {
    const descripteur = descripteurDEffort(modele.capabilities?.optionDescriptors);
    if (!descripteur) continue;
    for (const choix of descripteur.options) {
      if (parId.has(choix.id)) continue;
      parId.set(choix.id, { id: choix.id, label: choix.label });
    }
  }
  return [...parId.values()];
}

/** Le libellé d'un niveau tel qu'un modèle l'écrit, ou l'id brut à défaut. */
export function libelleDuNiveau(niveaux: ReadonlyArray<NiveauDEffort>, id: string): string | null {
  if (id === EFFORT_REPORTE) return null;
  return niveaux.find((niveau) => niveau.id === id)?.label ?? id;
}

/**
 * La sélection de modèle d'un fil neuf, effort par défaut appliqué — ou
 * `null` quand il n'y a rien à écrire.
 *
 * `null` dans QUATRE cas, tous des refus délibérés :
 * 1. le réglage vaut `""` — l'utilisateur n'a rien décidé, on ne touche à rien ;
 * 2. le modèle n'expose aucun réglage d'effort ;
 * 3. le modèle n'offre PAS ce niveau-là — on ne lui envoie jamais une valeur
 *    qu'il n'a pas déclarée ;
 * 4. l'effort demandé est déjà celui en place — écrire pour rien ferait
 *    bouger l'état du brouillon sans raison.
 *
 * Les AUTRES options (fenêtre de contexte, palier de service, mode rapide)
 * sont préservées telles quelles : ce réglage gouverne l'effort, rien d'autre.
 */
export function selectionAvecEffortParDefaut(input: {
  readonly selection: ModelSelection | null | undefined;
  readonly descripteurs: ReadonlyArray<ProviderOptionDescriptor> | null | undefined;
  readonly defaut: string;
}): ModelSelection | null {
  const defaut = input.defaut.trim();
  if (defaut === EFFORT_REPORTE) return null;

  const selection = input.selection;
  if (!selection) return null;

  const descripteur = descripteurDEffort(input.descripteurs);
  if (!descripteur) return null;
  if (!descripteur.options.some((choix) => choix.id === defaut)) return null;

  const actuel = getProviderOptionCurrentValue(descripteur);
  if (actuel === defaut) return null;

  const autres = (selection.options ?? []).filter((option) => option.id !== descripteur.id);
  const options: ReadonlyArray<ProviderOptionSelection> = [
    ...autres,
    { id: descripteur.id, value: defaut },
  ];
  return { ...selection, options };
}
