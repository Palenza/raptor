"use client";

import type { ServerProvider } from "@t3tools/contracts";

import { etatDeRotation, phraseDeRotation } from "./rotationPossible.logic";

/**
 * LA ROTATION EST-ELLE POSSIBLE CHEZ TOI — dit avant tout le reste.
 *
 * `BandeAttention` montre ce qui est cassé maintenant. Cette bande-ci répond
 * à la question d'avant : ce montage peut-il seulement relayer ? Avec un seul
 * compte, tout l'appareillage de rotation s'affiche et ne servira jamais —
 * et rien, jusqu'ici, ne le disait.
 */
export function BandeDeRotation(props: {
  readonly providers: ReadonlyArray<ServerProvider>;
  readonly nomDuPilote?: (driver: string) => string | undefined;
}) {
  const phrase = phraseDeRotation(etatDeRotation(props.providers, props.nomDuPilote));
  if (phrase === null) return null;

  return (
    <div
      className={
        phrase.ton === "actif"
          ? "rounded-lg border border-border/60 bg-muted/30 px-3 py-2.5"
          : "rounded-lg border border-amber-500/40 bg-amber-500/5 px-3 py-2.5"
      }
    >
      <div className="text-xs font-medium text-foreground">{phrase.titre}</div>
      <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">{phrase.detail}</p>
    </div>
  );
}
