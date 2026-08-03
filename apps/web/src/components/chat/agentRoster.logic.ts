import type { OrchestrationThreadActivity } from "@t3tools/contracts";

/**
 * Le ROSTER D'AGENTS d'un tour : qui a été lancé, qui travaille, qui a fini.
 *
 * CE QUE LE FLUX ENVOIE — et ce qu'il n'envoie PAS. Trois évènements, tous
 * porteurs d'un `taskId` (schémas dans `packages/contracts/src/providerRuntime.ts`,
 * clés persistées par `apps/server/src/orchestration/Layers/ProviderRuntimeIngestion.ts`,
 * qui renomme `description` en `detail` ou `title` selon l'évènement) :
 *
 *   · task.started   { taskId, taskType?, detail? }   ← le nom est dans `detail`
 *   · task.progress  { taskId, title?, summary?, detail?, lastToolName?, usage? }
 *   · task.completed { taskId, status, title?, summary?, detail?, usage? }
 *
 * Il n'existe AUCUNE notion de phase, d'étape, de groupe ni de parent : rien
 * dans le flux ne déclare « voici les N agents de l'étape Vérification ». Un
 * agent n'existe donc pour nous qu'à partir de SON `task.started`. On ne peint
 * jamais les agents d'une étape à venir — on ne les connaît pas, et un agent
 * fantôme serait pire qu'un panneau muet.
 *
 * LES TROIS ÉTATS. Un seul discriminant : les évènements REÇUS pour ce taskId.
 *
 *   état      | évènements reçus              | chiffres           | rendu
 *   ----------|-------------------------------|--------------------|----------------------
 *   declared  | task.started, rien de plus     | AUCUN              | gris creux, nom seul
 *   active    | … + au moins un task.progress  | vivants            | bleu plein, halo
 *   settled   | … + task.completed             | figés au dernier   | gris plein, chiffres
 *
 * `declared` n'est pas un état inventé pour meubler : c'est la fenêtre, parfois
 * longue, entre le lancement d'un agent et son premier rapport. Son nom est
 * connu, rien d'autre ne l'est — on affiche donc le nom, et rien d'autre.
 *
 * Ce que le flux ne permet pas de compter : le NOMBRE d'outils par agent.
 * `usage` ne porte que des tokens, et seul le DERNIER outil est nommé
 * (`lastToolName`). Il n'y a donc pas de colonne « outils » par agent — un
 * compte inventé serait un mensonge, un compte à zéro aussi.
 */

export type AgentLifecycle = "declared" | "active" | "settled";

export interface RosterAgent {
  readonly taskId: string;
  /** Le nom envoyé par le fournisseur. Jamais fabriqué à partir du taskId. */
  readonly name: string;
  readonly lifecycle: AgentLifecycle;
  /** Premier évènement vu pour cet agent — la base de son chrono. */
  readonly startedAt: string;
  /** La phrase d'activité la plus récente. Absente tant que rien n'est rapporté. */
  readonly activity?: string;
  /** Le dernier outil nommé par le fournisseur. */
  readonly lastTool?: string;
  /** Tokens cumulés tels que rapportés. Absent si le fournisseur n'a rien chiffré. */
  readonly tokens?: number;
  readonly outcome?: "completed" | "failed" | "stopped";
  readonly settledAt?: string;
}

export interface RosterMark {
  readonly taskId: string;
  readonly lifecycle: AgentLifecycle;
}

export interface RosterPattern {
  /** Une marque par agent, dans l'ordre de lancement — jamais retriée par état. */
  readonly marks: ReadonlyArray<RosterMark>;
  readonly declared: number;
  readonly active: number;
  readonly settled: number;
  /** Les agents CONNUS à cet instant. Ce n'est pas une prédiction du total final. */
  readonly total: number;
}

/** Les quatre compteurs de tokens qu'Anthropic renvoie dans `usage`. */
const TOKEN_FIELDS = [
  "input_tokens",
  "output_tokens",
  "cache_read_input_tokens",
  "cache_creation_input_tokens",
] as const;

const asRecord = (value: unknown): Record<string, unknown> | undefined =>
  value !== null && typeof value === "object" ? (value as Record<string, unknown>) : undefined;

const asText = (value: unknown): string | undefined => {
  if (typeof value !== "string") {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
};

/**
 * On additionne ce que le fournisseur envoie, sans rien deviner : si aucun
 * champ n'est un nombre, il n'y a PAS de chiffre à montrer — et zéro n'est pas
 * un chiffre, c'est une absence déguisée.
 */
const sumTokens = (usage: unknown): number | undefined => {
  const record = asRecord(usage);
  if (record === undefined) {
    return undefined;
  }
  const total = TOKEN_FIELDS.map((field) =>
    typeof record[field] === "number" ? (record[field] as number) : 0,
  ).reduce((sum, value) => sum + value, 0);
  return total > 0 ? total : undefined;
};

const TASK_KINDS = new Set(["task.started", "task.progress", "task.completed"]);

const OUTCOMES = new Set(["completed", "failed", "stopped"]);

interface Draft {
  taskId: string;
  name: string;
  /** Vrai dès qu'un nom vient d'un champ de NOM (`title`/`detail`), pas d'un résumé. */
  named: boolean;
  lifecycle: AgentLifecycle;
  startedAt: string;
  activity?: string;
  lastTool?: string;
  tokens?: number;
  outcome?: "completed" | "failed" | "stopped";
  settledAt?: string;
}

/**
 * Projette les activités d'un tour en roster d'agents.
 *
 * L'ordre de sortie est celui du PREMIER évènement de chaque agent, et il ne
 * bouge plus : une pastille garde sa place quand son agent change d'état.
 */
export function deriveAgentRoster(
  activities: ReadonlyArray<OrchestrationThreadActivity>,
): ReadonlyArray<RosterAgent> {
  const drafts = new Map<string, Draft>();

  for (const activity of activities) {
    if (!TASK_KINDS.has(activity.kind)) {
      continue;
    }
    const payload = asRecord(activity.payload);
    const taskId = asText(payload?.["taskId"]);
    if (taskId === undefined) {
      continue;
    }

    // `title` porte le nom sur progress/completed, `detail` le porte sur
    // started. Le résumé de l'activité ne sert que de dernier recours : c'est
    // une phrase du serveur (« Task started »), pas un nom d'agent, et le
    // premier vrai nom qui arrive doit pouvoir le remplacer.
    const named = asText(payload?.["title"]) ?? asText(payload?.["detail"]);

    let draft = drafts.get(taskId);
    if (draft === undefined) {
      draft = {
        taskId,
        name: named ?? activity.summary,
        named: named !== undefined,
        lifecycle: "declared",
        startedAt: activity.createdAt,
      };
      drafts.set(taskId, draft);
    } else if (named !== undefined) {
      draft.name = named;
      draft.named = true;
    }

    if (activity.kind === "task.progress") {
      if (draft.lifecycle === "declared") {
        draft.lifecycle = "active";
      }
      const activityLine = asText(payload?.["summary"]);
      if (activityLine !== undefined) {
        draft.activity = activityLine;
      }
      const lastTool = asText(payload?.["lastToolName"]);
      if (lastTool !== undefined) {
        draft.lastTool = lastTool;
      }
    }

    if (activity.kind === "task.completed") {
      draft.lifecycle = "settled";
      draft.settledAt = activity.createdAt;
      const status = asText(payload?.["status"]);
      if (status !== undefined && OUTCOMES.has(status)) {
        draft.outcome = status as "completed" | "failed" | "stopped";
      }
    }

    const tokens = sumTokens(payload?.["usage"]);
    if (tokens !== undefined) {
      draft.tokens = tokens;
    }
  }

  return [...drafts.values()].map((draft) => ({
    taskId: draft.taskId,
    name: draft.name,
    lifecycle: draft.lifecycle,
    startedAt: draft.startedAt,
    ...(draft.activity === undefined ? {} : { activity: draft.activity }),
    ...(draft.lastTool === undefined ? {} : { lastTool: draft.lastTool }),
    ...(draft.tokens === undefined ? {} : { tokens: draft.tokens }),
    ...(draft.outcome === undefined ? {} : { outcome: draft.outcome }),
    ...(draft.settledAt === undefined ? {} : { settledAt: draft.settledAt }),
  }));
}

/**
 * Le MOTIF de la frise : une marque par agent, à sa place, plus les compteurs
 * que l'en-tête affiche.
 *
 * C'est la seule fonction qui décide ce que compte l'en-tête — la carte du
 * panneau et toute autre surface lisent le même motif, jamais un recompte
 * parallèle qui finirait par diverger.
 */
export function deriveRosterPattern(agents: ReadonlyArray<RosterAgent>): RosterPattern {
  const marks = agents.map((agent) => ({ taskId: agent.taskId, lifecycle: agent.lifecycle }));
  const count = (lifecycle: AgentLifecycle) =>
    marks.filter((mark) => mark.lifecycle === lifecycle).length;
  return {
    marks,
    declared: count("declared"),
    active: count("active"),
    settled: count("settled"),
    total: marks.length,
  };
}
