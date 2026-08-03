"use client";

import type { ProviderSettingsFormApercu } from "@t3tools/contracts";

import { apercuDesArguments, apercuDesDrapeaux, ligneLancee } from "./apercuArguments";

/**
 * CE QUI SERA LANCÉ, SOUS LE CHAMP QUI LE DÉCIDE.
 *
 * Un champ « Launch arguments » est une boîte noire : on y tape du texte, il
 * part dans un lancement de processus, et rien ne revient. C'est la peur que
 * ce panneau doit désamorcer — « je ne sais même pas quelle valeur mettre, ni
 * ce que j'obtiens ».
 *
 * L'aperçu ne valide RIEN et ne corrige RIEN : il ne connaît pas les options
 * acceptées par chaque CLI, et prétendre le contraire ferait refuser demain
 * un drapeau ajouté par une mise à jour. Il montre seulement ce que Raptor a
 * COMPRIS de la ligne — et ce qu'il va en perdre.
 */
export function ApercuDArguments({
  saisie,
  mode,
  commande,
}: {
  readonly saisie: string;
  readonly mode: ProviderSettingsFormApercu;
  readonly commande: readonly string[];
}) {
  // Rien de tapé : pas d'aperçu. Un cadre vide sous chaque champ vide serait
  // du bruit permanent pour la grande majorité qui ne touche jamais à ça.
  if (saisie.trim().length === 0) return null;

  const { jetons, alerte } = apercuDesArguments(saisie);
  const drapeaux = mode === "drapeaux" ? apercuDesDrapeaux(saisie) : null;
  const alertes = drapeaux ? drapeaux.alertes : alerte === null ? [] : [alerte];

  return (
    <div className="mt-2 rounded-md border border-border/60 bg-muted/30 px-2.5 py-2">
      <div className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
        {mode === "drapeaux" ? "Options retenues" : "Ce qui sera lancé"}
      </div>

      {mode === "drapeaux" && drapeaux ? (
        <div className="mt-1.5 flex flex-wrap gap-1">
          {drapeaux.drapeaux.length === 0 ? (
            <span className="text-[11px] text-muted-foreground">Aucune option retenue.</span>
          ) : (
            drapeaux.drapeaux.map((drapeau) => (
              <span
                key={drapeau.nom}
                className="rounded bg-background px-1.5 py-0.5 font-mono text-[11px] text-foreground"
              >
                --{drapeau.nom}
                {drapeau.valeur === null ? "" : ` ${drapeau.valeur}`}
              </span>
            ))
          )}
        </div>
      ) : (
        <code className="mt-1.5 block break-all font-mono text-[11px] text-foreground">
          {ligneLancee(commande, jetons)}
        </code>
      )}

      {alertes.map((phrase) => (
        <p key={phrase} className="mt-1.5 text-[11px] text-amber-600 dark:text-amber-400">
          {phrase}
        </p>
      ))}
    </div>
  );
}
