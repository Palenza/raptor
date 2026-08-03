import { useEffect, useMemo, useState } from "react";

import { useRouter } from "@tanstack/react-router";
import { ChevronRightIcon, Loader2Icon } from "lucide-react";

import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";

import { cn } from "../../lib/utils";
import {
  deriveLatestContextWindowSnapshot,
  formatContextWindowTokens,
} from "../../lib/contextWindow";
import { useProjects, useThreadDetail, useThreadShells } from "../../state/entities";
import {
  deriveAgentRoster,
  deriveRosterPattern,
  type AgentLifecycle,
  type RosterAgent,
  type RosterPattern,
} from "./agentRoster.logic";
import { deriveTaskPanelSections } from "./ThreadTasksPanel";

/**
 * « Tâches en arrière-plan » GLOBAL (demande fondateur 29/07, calqué sur le
 * panneau de Claude Code) : tous les fils en train de TRAVAILLER, tous
 * projets confondus — chrono vivant, tokens, nombre d'outils, et les agents
 * du fil en sous-lignes. Cliquer une carte rouvre le fil. Les fils
 * récemment terminés vivent dans une section repliée, comptée.
 */

const DONE_CAP = 20;

/** Accord du pluriel — « 1 agent », « 3 agents ». */
const pluriel = (count: number, mot: string): string => `${count} ${mot}${count > 1 ? "s" : ""}`;

function formatElapsed(from: string | null, now: number): string {
  if (from === null) return "…";
  const seconds = Math.max(0, Math.floor((now - Date.parse(from)) / 1000));
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  if (h > 0) return `${h}h ${String(m).padStart(2, "0")}min ${String(s).padStart(2, "0")}s`;
  if (m > 0) return `${m}min ${String(s).padStart(2, "0")}s`;
  return `${s}s`;
}

function isWorking(shell: EnvironmentThreadShell): boolean {
  return (
    shell.latestTurn?.state === "running" ||
    shell.session?.status === "running" ||
    shell.session?.status === "starting"
  );
}

/** Une carte de fil en cours — s'abonne à SON détail pour les métriques. */
function RunningTaskCard({ shell, now }: { shell: EnvironmentThreadShell; now: number }) {
  const router = useRouter();
  const ref = useMemo(
    () => scopeThreadRef(shell.environmentId, shell.id),
    [shell.environmentId, shell.id],
  );
  const detail = useThreadDetail(ref);
  const projects = useProjects();
  const projectTitle =
    projects.find(
      (project) => project.environmentId === shell.environmentId && project.id === shell.projectId,
    )?.title ?? null;

  const turnId = shell.latestTurn?.turnId ?? null;
  const { toolCount, tokensLabel, roster, pattern } = useMemo(() => {
    const activities = detail?.activities ?? [];
    const turnActivities =
      turnId === null ? activities : activities.filter((activity) => activity.turnId === turnId);
    const sections = deriveTaskPanelSections(turnActivities);
    const contextWindow = deriveLatestContextWindowSnapshot(activities);
    // Le roster se lit dans les activités BRUTES, pas dans le journal partagé :
    // celui-ci masque `task.started`, et sans ce départ un agent reste
    // invisible jusqu'à son premier rapport — parfois très longtemps, pendant
    // lesquelles le panneau affirmerait « rien ne tourne » alors que si.
    const agents = deriveAgentRoster(turnActivities);
    return {
      toolCount: sections.running.length + sections.settled.length,
      tokensLabel:
        contextWindow?.usedTokens != null
          ? formatContextWindowTokens(contextWindow.usedTokens)
          : null,
      roster: agents,
      pattern: deriveRosterPattern(agents),
    };
  }, [detail?.activities, turnId]);

  const [rosterOpen, setRosterOpen] = useState(false);
  // Par défaut on montre ce qui n'est pas fini : les actifs, et les lancés qui
  // n'ont encore rien rapporté. Les terminés restent dans la frise, où leur
  // pastille dit déjà tout, et se déplient à la demande.
  const visibles = rosterOpen ? roster : roster.filter((agent) => agent.lifecycle !== "settled");

  return (
    <div className="rounded-xl bg-muted/40">
      <button
        type="button"
        onClick={() =>
          void router.navigate({
            to: "/$environmentId/$threadId",
            params: { environmentId: shell.environmentId, threadId: shell.id },
          })
        }
        className="w-full cursor-pointer rounded-xl px-3 pt-2.5 pb-1 text-left transition-colors hover:bg-muted/60"
      >
        <div className="flex items-center gap-2">
          <Loader2Icon className="size-3.5 shrink-0 animate-spin text-muted-foreground/70" />
          <span className="min-w-0 flex-1 truncate text-[13px] font-medium">{shell.title}</span>
        </div>
        <div className="flex items-center gap-2 pt-1 pl-5.5 text-[11px] tabular-nums text-muted-foreground/70">
          {projectTitle ? <span className="truncate">{projectTitle}</span> : null}
          <span>{formatElapsed(shell.latestTurn?.startedAt ?? null, now)}</span>
          {tokensLabel ? <span>{tokensLabel} tokens</span> : null}
          <span>{pluriel(toolCount, "outil")}</span>
        </div>
      </button>

      {pattern.total > 0 ? (
        <div className="px-3 pb-2.5 pl-5.5">
          <AgentFrise pattern={pattern} />
          {visibles.length > 0 ? (
            <div className="mt-2 flex flex-col gap-1.5 border-l border-border/40 pl-2.5">
              {visibles.map((agent) => (
                <AgentLigne key={agent.taskId} agent={agent} now={now} />
              ))}
            </div>
          ) : null}
          {pattern.settled > 0 ? (
            <button
              type="button"
              onClick={() => setRosterOpen((open) => !open)}
              className="mt-1.5 flex cursor-pointer items-center gap-1 text-[11px] text-muted-foreground/60 transition-colors hover:text-muted-foreground"
            >
              <ChevronRightIcon
                className={cn("size-3 transition-transform", rosterOpen && "rotate-90")}
              />
              Terminés <span className="tabular-nums">{pattern.settled}</span>
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

/**
 * LA FRISE — une pastille par agent, à sa place de lancement, qui ne bouge
 * plus. Les pleines et les creuses se mêlent selon l'ordre RÉEL d'achèvement,
 * jamais de gauche à droite : ce n'est pas une barre de progression.
 *
 * Elle s'enroule sur autant de rangs qu'il faut. Aucun « … et N autres » :
 * tronquer la frise reviendrait à cacher des agents qui existent.
 */
function AgentFrise({ pattern }: { pattern: RosterPattern }) {
  return (
    <div className="pt-2">
      {/* La ligne de comptes qui suit dit la même chose en toutes lettres :
          la frise est donc muette pour les lecteurs d'écran plutôt que de
          répéter N pastilles une à une. */}
      <div aria-hidden className="flex flex-wrap gap-1">
        {pattern.marks.map((mark) => (
          <span
            key={mark.taskId}
            className={cn("size-1.5 rounded-full", PASTILLE_CLASSE[mark.lifecycle])}
          />
        ))}
      </div>
      {/* Ce compte dit ce qui est CONNU à cet instant, pas un total prédit :
          il monte quand de nouveaux agents démarrent. */}
      <div className="flex flex-wrap items-baseline gap-x-2 pt-1.5 text-[11px] tabular-nums text-muted-foreground/60">
        <span>{pluriel(pattern.total, "agent")}</span>
        {pattern.active > 0 ? <span>{pattern.active} en cours</span> : null}
        {pattern.declared > 0 ? <span>{pluriel(pattern.declared, "lancé")}</span> : null}
      </div>
    </div>
  );
}

/**
 * LES TROIS ÉTATS À L'ÉCRAN. La forme porte l'information, l'animation ne fait
 * que la souligner — sous `prefers-reduced-motion` (voir `index.css`), la
 * pastille active reste figée à sa pleine clarté, et le trio reste lisible.
 *
 *   état      | pastille                  | ce que la ligne montre
 *   ----------|---------------------------|--------------------------------------
 *   declared  | creuse, gris (bordure)    | le NOM seul — rien n'est encore mesuré
 *   active    | pleine, bleu + halo       | nom, activité, dernier outil, tokens
 *   settled   | pleine, gris              | nom et les derniers chiffres, figés
 */
const PASTILLE_CLASSE: Record<AgentLifecycle, string> = {
  declared: "border border-muted-foreground/60",
  active: "agent-pastille-active bg-sky-400",
  settled: "bg-muted-foreground/50",
};

function AgentLigne({ agent, now }: { agent: RosterAgent; now: number }) {
  const settled = agent.lifecycle === "settled";
  // Le chrono d'un agent terminé s'arrête à SA fin ; celui d'un agent qui
  // travaille suit l'horloge. Une date illisible retombe sur l'horloge plutôt
  // que d'afficher « NaNs ».
  const fin = agent.settledAt === undefined ? Number.NaN : Date.parse(agent.settledAt);
  const arret = Number.isNaN(fin) ? now : fin;
  return (
    <div className="flex min-w-0 items-baseline gap-2">
      <span
        aria-hidden
        className={cn(
          "mt-1 size-1.5 shrink-0 self-start rounded-full",
          PASTILLE_CLASSE[agent.lifecycle],
        )}
      />
      <div className="min-w-0 flex-1">
        <div
          className={cn(
            "truncate text-[11.5px] leading-4 font-medium",
            settled ? "text-muted-foreground/70" : "text-foreground/80",
          )}
        >
          {agent.name}
        </div>
        {/* Un agent lancé mais encore muet n'a PAS d'activité : on laisse la
            place vide plutôt que d'y écrire une phrase qu'il n'a pas dite. */}
        {agent.activity && agent.activity !== agent.name ? (
          <div className="truncate text-[11px] leading-4 text-muted-foreground/60">
            {agent.activity}
          </div>
        ) : null}
      </div>
      {/* Les chiffres à droite, alignés : on les compare d'un coup d'œil entre
          agents. Rien ne s'affiche si rien n'est mesuré — jamais de zéro
          inventé, et le chrono d'un agent terminé s'arrête à sa fin. */}
      <div className="flex shrink-0 items-baseline gap-2 text-[10.5px] tabular-nums text-muted-foreground/50">
        {agent.lastTool ? <span className="max-w-24 truncate">{agent.lastTool}</span> : null}
        {agent.tokens ? <span>{formatContextWindowTokens(agent.tokens)}</span> : null}
        <span>{formatElapsed(agent.startedAt, arret)}</span>
      </div>
    </div>
  );
}

export function BackgroundTasksSection() {
  const shells = useThreadShells();
  const router = useRouter();
  const [doneOpen, setDoneOpen] = useState(false);

  const { working, done } = useMemo(() => {
    const visible = shells.filter((shell) => shell.archivedAt === null);
    const workingShells = visible
      .filter(isWorking)
      .toSorted((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
    const doneShells = visible
      .filter(
        (shell) =>
          !isWorking(shell) &&
          shell.latestTurn !== null &&
          (shell.latestTurn.state === "completed" ||
            shell.latestTurn.state === "error" ||
            shell.latestTurn.state === "interrupted"),
      )
      .toSorted((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
    return { working: workingShells, done: doneShells };
  }, [shells]);

  // Chrono vivant partagé — ne bat que quand quelque chose tourne.
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    if (working.length === 0) {
      setNow(null);
      return;
    }
    setNow(Date.now());
    const interval = window.setInterval(() => setNow(Date.now()), 1_000);
    return () => window.clearInterval(interval);
  }, [working.length]);

  return (
    <div className="flex flex-col gap-1 px-2 pt-2">
      <div className="px-2 pt-1 pb-1 text-[11px] font-medium tracking-wide text-muted-foreground/60 uppercase">
        En cours
      </div>
      {working.length === 0 ? (
        <p className="px-2 pb-1 text-[12px] text-muted-foreground/50">
          Rien ne tourne en arrière-plan.
        </p>
      ) : (
        working.map((shell) => (
          <RunningTaskCard
            key={`${shell.environmentId}:${shell.id}`}
            shell={shell}
            now={now ?? Date.now()}
          />
        ))
      )}

      <button
        type="button"
        onClick={() => setDoneOpen((open) => !open)}
        className="mt-1 flex cursor-pointer items-center gap-1 px-2 py-1 text-[11px] font-medium tracking-wide text-muted-foreground/60 uppercase transition-colors hover:text-muted-foreground"
      >
        Terminé <span className="tabular-nums">{done.length}</span>
        <ChevronRightIcon className={cn("size-3 transition-transform", doneOpen && "rotate-90")} />
      </button>
      {doneOpen
        ? done.slice(0, DONE_CAP).map((shell) => {
            const turn = shell.latestTurn;
            const duration =
              turn?.startedAt && turn.completedAt
                ? formatElapsed(turn.startedAt, Date.parse(turn.completedAt))
                : null;
            return (
              <button
                key={`${shell.environmentId}:${shell.id}`}
                type="button"
                onClick={() =>
                  void router.navigate({
                    to: "/$environmentId/$threadId",
                    params: { environmentId: shell.environmentId, threadId: shell.id },
                  })
                }
                className="flex w-full cursor-pointer items-center gap-2 rounded-lg px-3 py-1.5 text-left transition-colors hover:bg-muted/50"
              >
                <span
                  className={cn(
                    "size-1.5 shrink-0 rounded-full",
                    turn?.state === "error"
                      ? "bg-red-400"
                      : turn?.state === "interrupted"
                        ? "bg-amber-400/80"
                        : "bg-emerald-400/80",
                  )}
                />
                <span className="min-w-0 flex-1 truncate text-[12px]">{shell.title}</span>
                {duration ? (
                  <span className="shrink-0 text-[11px] tabular-nums text-muted-foreground/60">
                    {duration}
                  </span>
                ) : null}
              </button>
            );
          })
        : null}
    </div>
  );
}
