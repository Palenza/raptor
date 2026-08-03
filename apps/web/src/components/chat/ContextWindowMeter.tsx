import { ChevronRightIcon } from "lucide-react";
import { useCallback, useRef, useState } from "react";

import type { ProviderInstanceId, ServerProvider } from "@t3tools/contracts";

import { cn } from "~/lib/utils";
import { type ContextWindowSnapshot, formatContextWindowTokens } from "~/lib/contextWindow";
import { t } from "../../langue";
import { RedactedSensitiveText } from "../settings/RedactedSensitiveText";
import { usePrimaryEnvironment } from "../../state/environments";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { Popover, PopoverPopup, PopoverTrigger } from "../ui/popover";
import { ProviderRateLimitGauges } from "../settings/ProviderRateLimitGauges";
import { presentProviderRateLimits } from "../settings/providerRateLimits";
import type { CompteDuRond } from "./comptesDuRond";
import { useComptesDuRond } from "./useComptesDuRond";
import {
  cleDeGroupe,
  cleDePoste,
  presenterVentilation,
  segmentsDeBarre,
  type GroupeAffiche,
  type PosteAffiche,
  type VentilationAffichee,
} from "./ventilationContexte.logic";

/** At most one hover-triggered refresh per meter per window. */
const HOVER_REFRESH_THROTTLE_MS = 15_000;

/**
 * Opening the popover IS the "someone is looking" moment: fire a targeted
 * provider refresh so the plan-usage figures are seconds old, never minutes
 * (« je ne veux plus jamais voir updated il y a vingt minutes », 29/07). The
 * server piggybacks an account-usage fetch on the probe and streams fresh
 * snapshots back; failures degrade to the stored figures.
 */
function useRefreshRateLimitsOnOpen(instanceId: ProviderInstanceId | null | undefined) {
  const primaryEnvironment = usePrimaryEnvironment();
  const refreshProviders = useAtomCommand(serverEnvironment.refreshProviders, {
    reportFailure: false,
  });
  const lastRefreshAtRef = useRef(0);
  return useCallback(
    (open: boolean) => {
      if (!open || !instanceId || !primaryEnvironment) return;
      const now = Date.now();
      if (now - lastRefreshAtRef.current < HOVER_REFRESH_THROTTLE_MS) return;
      lastRefreshAtRef.current = now;
      void refreshProviders({
        environmentId: primaryEnvironment.environmentId,
        input: { instanceId },
      });
    },
    [instanceId, primaryEnvironment, refreshProviders],
  );
}

const TON_BARRE: Record<CompteDuRond["jauges"][number]["tone"], string> = {
  normal: "bg-muted-foreground/60",
  warning: "bg-warning",
  critical: "bg-destructive",
};

const TON_TEXTE: Record<CompteDuRond["jauges"][number]["tone"], string> = {
  normal: "text-muted-foreground/80",
  warning: "text-warning",
  critical: "text-destructive",
};

/**
 * Un compte, sous le rond. L'actif se distingue par sa PASTILLE et son texte
 * plein — pas par sa position : les trois comptes gardent le même rang d'une
 * bascule à l'autre, sinon la jauge qu'on lisait se déplace sous la souris.
 */
function CompteDuRondBloc({ compte }: { compte: CompteDuRond }) {
  return (
    <div className="grid gap-1">
      <div className="flex min-w-0 items-baseline gap-1.5">
        <span
          className={cn(
            "flex size-3.5 shrink-0 items-center justify-center self-center rounded-full text-[9px] font-semibold leading-none",
            compte.actif
              ? "bg-foreground text-background"
              : "bg-muted-foreground/20 text-muted-foreground/70",
          )}
          aria-hidden="true"
        >
          {compte.label}
        </span>
        {/* L'adresse ne s'affiche QUE sur demande. Ce rond est visible à
            chaque instant du travail, donc il part dans chaque capture
            d'écran, chaque partage de fenêtre, chaque démo — c'est la
            surface où une adresse en clair coûte le plus cher.

            Le `title` natif qui vivait ici était le pire des deux : il
            rendait l'adresse ENTIÈRE au survol, et il aurait survécu au
            floutage du texte sans qu'aucun test ne s'en aperçoive. La
            tooltip du composant le remplace — elle dit le GESTE, jamais
            la valeur. */}
        <RedactedSensitiveText
          value={compte.email}
          ariaLabel={t("courriel.basculer")}
          revealTooltip={t("courriel.reveler")}
          hideTooltip={t("courriel.masquer")}
          className={cn(
            "min-w-0 flex-1 truncate text-left leading-4",
            compte.actif ? "font-medium text-foreground/90" : "text-muted-foreground/60",
          )}
        />
        {compte.actif ? (
          <span className="shrink-0 text-[10px] leading-4 text-muted-foreground/70">actif</span>
        ) : null}
      </div>
      {compte.jauges.map((jauge) => (
        <div key={jauge.nom} className="grid gap-0.5">
          <div className="flex min-w-0 items-baseline justify-between gap-2 text-[10px] leading-4">
            <span className="truncate text-muted-foreground/60">{jauge.nom}</span>
            <span className="flex shrink-0 items-baseline gap-1.5">
              {jauge.resetLabel ? (
                <span className="text-muted-foreground/45">{jauge.resetLabel}</span>
              ) : null}
              <span className={cn("font-medium tabular-nums", TON_TEXTE[jauge.tone])}>
                {jauge.pctLabel}
              </span>
            </span>
          </div>
          <div
            className="h-1 w-full overflow-hidden rounded-full bg-muted/60"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(jauge.barPct)}
            aria-label={`${compte.label} — ${jauge.nom}`}
          >
            <div
              className={cn("h-full rounded-full", TON_BARRE[jauge.tone])}
              style={{ width: `${jauge.barPct}%` }}
            />
          </div>
        </div>
      ))}
      {compte.etat !== null ? (
        <p className="text-pretty text-[10px] leading-3.5 text-warning/80">{compte.etat}</p>
      ) : null}
    </div>
  );
}

/**
 * LA TEINTE D'UN POSTE SE DÉDUIT DE SON RANG.
 *
 * Le moteur rend bien une couleur, mais c'est une teinte de thème de terminal
 * — invérifiable ici, et étrangère à la palette de Raptor. Le dégradé par rang
 * est déterministe, tient dans les deux thèmes, et ne prétend jamais tenir du
 * moteur une information qu'on ne lui a pas demandée.
 *
 * Il plafonne : au-delà du 6e poste, tout le monde partage la teinte la plus
 * pâle. Continuer à diviser rendrait des postes invisibles sur le fond.
 */
function teinteDuRang(rang: number): string {
  const paliers = [88, 70, 55, 42, 32, 24];
  const part = paliers[Math.min(rang, paliers.length - 1)] ?? 24;
  return `color-mix(in oklab, var(--color-muted-foreground) ${part}%, transparent)`;
}

function formatPercentage(value: number | null): string | null {
  if (value === null || !Number.isFinite(value)) {
    return null;
  }
  if (value < 10) {
    return `${value.toFixed(1).replace(/\.0$/, "")}%`;
  }
  return `${Math.round(value)}%`;
}

/** Une ligne de poste : sa pastille, son nom, son poids, sa part. */
function LigneDePoste({ poste }: { poste: PosteAffiche }) {
  const cle = cleDePoste(poste.cle);
  const libelle = cle ? t(cle) : poste.cle;
  return (
    <div className="flex min-w-0 items-baseline gap-1.5 text-[11px] leading-4">
      <span
        className={cn(
          "size-2 shrink-0 self-center rounded-[2px]",
          poste.differe && "border border-muted-foreground/35",
        )}
        style={poste.differe ? undefined : { backgroundColor: teinteDuRang(poste.rang) }}
        aria-hidden="true"
      />
      <span className="min-w-0 flex-1 truncate text-muted-foreground/70">{libelle}</span>
      <span className="shrink-0 tabular-nums text-muted-foreground/80">
        {formatContextWindowTokens(poste.jetons)}
      </span>
      {/* Un différé n'occupe rien : il porte un TIRET, jamais « 0 % ». Zéro se
          lirait « négligeable » alors que ce poste pèse parfois le double du
          reste — il ne coûte simplement pas encore. */}
      <span
        className="w-10 shrink-0 text-right tabular-nums text-muted-foreground/55"
        title={poste.differe ? t("contexte.differe") : undefined}
      >
        {poste.part === null ? "—" : `${poste.part.toFixed(1)}%`}
      </span>
    </div>
  );
}

/**
 * CE QU'UN GROUPE CONTIENT — sans état, rendu par ses seules props.
 *
 * Séparé de la ligne qui l'ouvre pour une raison de PREUVE : ce dépôt n'a pas
 * d'environnement DOM pour les composants, donc aucun test ne peut cliquer.
 * Sorti ainsi, le contenu déplié se rend et s'affirme directement ; seul le
 * basculement lui-même se vérifie dans l'application.
 */
export function ContenuDeGroupe({ groupe }: { groupe: GroupeAffiche }) {
  return (
    <div className="grid gap-0.5 pb-1 pl-4">
      {groupe.entrees.map((entree) => (
        <div key={entree.nom} className="flex min-w-0 items-baseline gap-1.5 text-[11px] leading-4">
          <span className="min-w-0 flex-1 truncate text-muted-foreground/50">{entree.nom}</span>
          {/* Un serveur MCP porte N outils ; un agent n'est que lui-même. Le
              compte ne s'affiche donc que là où il veut dire quelque chose —
              sinon chaque ligne porterait un « 1 » sans objet. */}
          {entree.nombre !== undefined ? (
            <span className="shrink-0 tabular-nums text-muted-foreground/40">×{entree.nombre}</span>
          ) : null}
          <span className="w-10 shrink-0 text-right tabular-nums text-muted-foreground/55">
            {formatContextWindowTokens(entree.jetons)}
          </span>
        </div>
      ))}
      {/* UNE TRONCATURE SE DIT. Une liste coupée en silence se lit comme une
          liste complète — et c'est le nom manquant qu'on cherchait. */}
      {groupe.ecartees > 0 ? (
        <div className="pt-0.5 text-[10px] leading-4 text-muted-foreground/40">
          {`+ ${groupe.ecartees} ${t("contexte.ecartees")}`}
        </div>
      ) : null}
    </div>
  );
}

/**
 * UN GROUPE — refermé par défaut, ouvert d'un clic sur ce qu'il contient.
 *
 * Il n'est cliquable QUE s'il a des entrées : un relevé d'avant le 04/08 n'en
 * porte pas, et un chevron qui n'ouvre rien se lit comme une panne. Sans
 * entrées, la ligne reste une ligne — le poids et le compte restent justes.
 */
function LigneDeGroupe({ groupe }: { groupe: GroupeAffiche }) {
  const [ouvert, setOuvert] = useState(false);
  const cle = cleDeGroupe(groupe.cle);
  const libelle = cle ? t(cle) : groupe.cle;
  const ouvrable = groupe.entrees.length > 0;

  const entete = (
    <>
      <span className="min-w-0 flex-1 truncate text-left text-muted-foreground/60">{libelle}</span>
      <span className="shrink-0 tabular-nums text-muted-foreground/80">
        {formatContextWindowTokens(groupe.jetons)}
      </span>
      {/* Le COMPTE, pas une part : « 174 k » ne dit pas quoi faire, « 174 k
          pour 326 outils » dit qu'il y a des serveurs à débrancher. */}
      <span className="w-10 shrink-0 text-right tabular-nums text-muted-foreground/55">
        {groupe.nombre}
      </span>
    </>
  );

  return (
    <div className="grid gap-1">
      {ouvrable ? (
        <button
          type="button"
          onClick={() => setOuvert((etat) => !etat)}
          aria-expanded={ouvert}
          className="flex min-w-0 cursor-pointer items-baseline gap-1.5 rounded-sm text-[11px] leading-4 outline-none hover:text-foreground/90 focus-visible:ring-1 focus-visible:ring-ring"
        >
          <ChevronRightIcon
            className={cn(
              "size-3 shrink-0 self-center text-muted-foreground/50 transition-transform duration-150 motion-reduce:transition-none",
              ouvert && "rotate-90",
            )}
            aria-hidden="true"
          />
          {entete}
        </button>
      ) : (
        <div className="flex min-w-0 items-baseline gap-1.5 pl-4 text-[11px] leading-4">
          {entete}
        </div>
      )}
      {ouvert ? <ContenuDeGroupe groupe={groupe} /> : null}
    </div>
  );
}

/**
 * LA VENTILATION — ce qui remplit la fenêtre, poste par poste.
 *
 * Le total ventilé est affiché en tête de section : c'est le dénominateur des
 * parts. Sans lui, « 94 % » serait un pourcentage de rien de nommé — et le
 * jour où le moteur change ce qu'il compte, le lecteur verrait les parts
 * bouger sans jamais savoir pourquoi.
 */
export function VentilationDuContexte({ ventilation }: { ventilation: VentilationAffichee }) {
  const segments = segmentsDeBarre(ventilation);
  return (
    <div className="mt-1 border-t border-border/60 pt-2">
      <div className="flex items-baseline justify-between gap-3">
        <div className="font-medium text-muted-foreground text-xs">{t("contexte.ventilation")}</div>
        <div className="text-[11px] tabular-nums text-muted-foreground/70">
          {formatContextWindowTokens(ventilation.total)}
        </div>
      </div>
      {segments.length > 0 ? (
        <div className="mt-2 flex h-1.5 w-full overflow-hidden rounded-full bg-muted/60">
          {segments.map((segment) => (
            <div
              key={segment.cle}
              className="h-full first:rounded-l-full last:rounded-r-full"
              style={{ width: `${segment.largeur}%`, backgroundColor: teinteDuRang(segment.rang) }}
            />
          ))}
        </div>
      ) : null}
      <div className="mt-2 grid gap-1">
        {ventilation.postes.map((poste) => (
          <LigneDePoste key={poste.cle} poste={poste} />
        ))}
      </div>
      {ventilation.groupes.length > 0 ? (
        <div className="mt-2 grid gap-1 border-t border-border/40 pt-2">
          {ventilation.groupes.map((groupe) => (
            <LigneDeGroupe key={groupe.cle} groupe={groupe} />
          ))}
        </div>
      ) : null}
    </div>
  );
}

export function ContextWindowMeter(props: {
  usage: ContextWindowSnapshot;
  providerDisplayName?: string | null;
  /** The active account's subscription usage, shown alongside the context window. */
  rateLimits?: ServerProvider["rateLimits"];
  /** The instance those rate limits belong to — refreshed when the popover opens. */
  rateLimitsInstanceId?: ProviderInstanceId | null;
  /**
   * True when the instance's driver DOES report plan limits (Claude, Codex).
   * The section then always renders — with an honest "no reading yet" when
   * the account has not answered (walled, throttled, never probed), instead
   * of silently vanishing (reproche fondateur 29/07 : « ça ne montre
   * toujours pas le contexte global d'utilisation »).
   */
  rateLimitsExpected?: boolean;
}) {
  const { usage, providerDisplayName, rateLimits, rateLimitsInstanceId, rateLimitsExpected } =
    props;
  const rafraichirQuotas = useRefreshRateLimitsOnOpen(rateLimitsInstanceId);
  const { comptes, lireSiOuvert } = useComptesDuRond();
  const handleOpenChange = useCallback(
    (open: boolean) => {
      rafraichirQuotas(open);
      lireSiOuvert(open);
    },
    [lireSiOuvert, rafraichirQuotas],
  );
  const hasRateLimits =
    rateLimits !== undefined && presentProviderRateLimits({ rateLimits, now: Date.now() }) !== null;
  const showRateLimitsSection =
    hasRateLimits || (rateLimitsExpected === true && rateLimitsInstanceId != null);
  const ventilation = presenterVentilation(usage.breakdown);
  const usedPercentage = formatPercentage(usage.usedPercentage);
  const normalizedPercentage = Math.max(0, Math.min(100, usage.usedPercentage ?? 0));
  const radius = 9.75;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference - (normalizedPercentage / 100) * circumference;
  const totalProcessedTokens = usage.totalProcessedTokens ?? null;
  const showTotalProcessed = totalProcessedTokens !== null && totalProcessedTokens > 0;
  const isOverloaded = normalizedPercentage > 90;
  const usageColor = isOverloaded
    ? "var(--color-red-500)"
    : "color-mix(in oklab, var(--color-muted-foreground) 72%, transparent)";

  return (
    <Popover onOpenChange={handleOpenChange}>
      <PopoverTrigger
        openOnHover
        delay={150}
        closeDelay={0}
        render={
          <button
            type="button"
            className={cn(
              "inline-flex size-7 cursor-pointer items-center justify-center rounded-full border border-transparent text-muted-foreground outline-none transition-colors",
              "hover:bg-accent data-[pressed]:bg-accent",
              "focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-background",
            )}
            aria-label={
              usage.maxTokens !== null && usedPercentage
                ? `Context window ${usedPercentage} used`
                : `Context window ${formatContextWindowTokens(usage.usedTokens)} tokens used`
            }
          >
            <span className="relative flex size-5 items-center justify-center">
              <svg
                viewBox="0 0 24 24"
                className="-rotate-90 absolute inset-0 size-full transform-gpu"
                aria-hidden="true"
              >
                <circle
                  cx="12"
                  cy="12"
                  r={radius}
                  fill="none"
                  stroke="color-mix(in oklab, var(--color-muted-foreground) 24%, transparent)"
                  strokeWidth="3"
                />
                <circle
                  cx="12"
                  cy="12"
                  r={radius}
                  fill="none"
                  stroke={usageColor}
                  strokeWidth="3"
                  strokeLinecap="round"
                  strokeDasharray={circumference}
                  strokeDashoffset={dashOffset}
                  className="transition-[stroke-dashoffset] duration-500 ease-out motion-reduce:transition-none"
                />
              </svg>
            </span>
          </button>
        }
      />
      <PopoverPopup
        tooltipStyle
        side="top"
        align="end"
        className="dropdown-glass w-80 max-w-none border-0! bg-secondary! p-0 shadow-none! before:hidden"
      >
        <div className="flex flex-col gap-2 p-3">
          <div className="flex items-center justify-between gap-3">
            <div className="font-medium text-muted-foreground text-xs">Context Window</div>
            {usage.maxTokens !== null && usedPercentage ? (
              <div className="text-[11px] tabular-nums text-muted-foreground/70">
                <span>{usedPercentage}</span>
                <span className="mx-1">·</span>
                <span>
                  {formatContextWindowTokens(usage.usedTokens)}/
                  {formatContextWindowTokens(usage.maxTokens ?? null)}
                </span>
              </div>
            ) : (
              <div className="text-[11px] tabular-nums text-muted-foreground/70">
                {formatContextWindowTokens(usage.usedTokens)}
              </div>
            )}
          </div>
          {usage.maxTokens !== null ? (
            <div
              className="h-1.5 w-full overflow-hidden rounded-full bg-muted/60"
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(normalizedPercentage)}
              aria-label="Context window usage"
            >
              <div
                className="h-full rounded-full transition-[width,background-color] duration-500 ease-out motion-reduce:transition-none"
                style={{ width: `${normalizedPercentage}%`, backgroundColor: usageColor }}
              />
            </div>
          ) : null}
          {showTotalProcessed ? (
            <div className="flex items-center justify-between gap-3 text-[11px] leading-4">
              <span className="text-muted-foreground/60">Total processed</span>
              <span className="font-medium tabular-nums text-muted-foreground/80">
                {formatContextWindowTokens(totalProcessedTokens)}
              </span>
            </div>
          ) : null}
          {ventilation ? <VentilationDuContexte ventilation={ventilation} /> : null}
          {usage.compactsAutomatically ? (
            <div className="mt-1 text-pretty text-[11px] font-medium text-muted-foreground/70">
              {providerDisplayName ?? "It"} automatically compacts its context when needed.
            </div>
          ) : null}
          {/* LES TROIS COMPTES REMPLACENT LA SECTION DU DRIVER — ils ne s'y
              AJOUTENT pas.

              Le tableau local et le driver mesurent la MÊME chose par deux
              chemins : les quotas d'abonnement. Les afficher côte à côte
              donnerait deux pourcentages pour la même fenêtre, d'âges
              différents, sans moyen de savoir lequel croire — c'est la règle
              des deux chiffres pour une métrique.

              Le tableau est retenu quand il répond parce qu'il est le SEUL à
              connaître les trois comptes ; le driver ne voit que l'instance en
              cours. Quand le tableau se tait, on retombe sur le driver, qui est
              de première main. Jamais les deux en même temps. */}
          {comptes.kind === "comptes" ? (
            <div className="mt-1 border-t border-border/60 pt-2">
              <div className="font-medium text-muted-foreground text-xs">Abonnements</div>
              <div className="mt-2 grid gap-2.5">
                {comptes.comptes.map((compte) => (
                  <CompteDuRondBloc key={`${compte.label}-${compte.email}`} compte={compte} />
                ))}
              </div>
            </div>
          ) : showRateLimitsSection ? (
            <div className="mt-1 border-t border-border/60 pt-2">
              <div className="font-medium text-muted-foreground text-xs">Plan usage limits</div>
              {hasRateLimits ? (
                <ProviderRateLimitGauges rateLimits={rateLimits} />
              ) : (
                <p className="pt-1 text-pretty text-[11px] leading-4 text-muted-foreground/60">
                  No reading yet — the account has not reported its limits. Hovering here retries.
                </p>
              )}
            </div>
          ) : null}
        </div>
      </PopoverPopup>
    </Popover>
  );
}
