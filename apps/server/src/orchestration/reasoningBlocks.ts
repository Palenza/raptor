import {
  REASONING_ACTIVITY_KIND,
  type OrchestrationThreadActivity,
  type TurnId,
} from "@t3tools/contracts";

/**
 * LA RÉFLEXION DU MODÈLE, EN BLOCS QUI COULENT.
 *
 * Les trois fournisseurs (Claude, Codex, OpenCode) émettent déjà la réflexion
 * sous forme de deltas `content.delta` de `streamKind: "reasoning_text"`.
 * L'ingestion ne gardait que `assistant_text` et jetait le reste en silence.
 * Ce module tient l'état du bloc en cours ; l'ingestion l'emmène du flux à
 * l'activité de fil.
 *
 * ── Pourquoi une activité, et pas un champ de message ────────────────────
 *
 * `OrchestrationMessage.text` est une chaîne plate, sans notion de « part » :
 * y loger la réflexion demanderait une migration SQL, dupliquerait la règle
 * d'append (read model mémoire ET projection SQL) et ferait tourner le trigger
 * FTS à chaque jeton. Le `kind` d'une activité, lui, est une chaîne ouverte et
 * son `payload` est libre — rien à élargir, rien à migrer.
 *
 * ── Comment ça coule ─────────────────────────────────────────────────────
 *
 * Ré-émettre une activité avec le MÊME id la remplace (projector.ts : le
 * tableau est filtré sur l'id avant l'ajout). On ré-appende donc le même id
 * avec le texte accumulé, et le texte grandit à l'écran.
 */

/**
 * Tous les combien on ré-émet, en CARACTÈRES accumulés.
 *
 * Chaque ré-émission porte le texte ENTIER du bloc : émettre à chaque jeton
 * coûterait le carré de la longueur en octets sur le fil. À 96 caractères, un
 * bloc de 4 000 caractères tient en ~42 émissions au lieu de ~1 000, et l'œil
 * lit un flux continu — c'est la granularité d'une demi-ligne.
 *
 * Un seuil en CARACTÈRES, pas en millisecondes : il se teste sans horloge
 * simulée, et il ne dépend pas de la vitesse du réseau du jour.
 */
export const REASONING_FLUSH_CHARS = 96;

/**
 * Plafond par bloc. Aligné sur MAX_BUFFERED_ASSISTANT_CHARS, qui borne déjà le
 * texte d'assistant tamponné dans le même fichier — deux plafonds différents
 * pour deux textes du même tour seraient une incohérence à expliquer.
 */
export const MAX_REASONING_CHARS = 24_000;

/** Le libellé de la ligne. Anglais, comme « Plan updated » et « Runtime error ». */
export const REASONING_SUMMARY = "Thinking";

/**
 * En dessous, on n'écrit RIEN.
 *
 * Une durée qui clignote « 0s / 1s / 0s » sur des pensées courtes est du bruit
 * pur : elle attire l'œil sans rien apprendre, et elle apprend surtout à ne
 * plus regarder la ligne. Le seuil protège le silence, qui est le vrai
 * gardien de l'attention.
 */
const SEUIL_DUREE_VISIBLE_MS = 2_000;

/**
 * La durée d'une pensée, en mots courts — ou `null` quand elle ne vaut pas
 * d'être écrite.
 *
 * Rendue PURE et déterministe : les deux instants viennent des événements du
 * fournisseur, jamais d'une horloge murale. Une durée calculée sur `Date.now()`
 * aurait été intestable et aurait bougé selon la latence du réseau du jour.
 *
 * Les bornes défensives ne sont pas de la décoration : un horodatage illisible
 * ou un flux rejoué dans le désordre donneraient `NaN` ou une durée négative,
 * et « Thinking · NaNs » est pire que pas de durée du tout.
 */
export function dureeDeReflexion(input: {
  readonly debut: string;
  readonly maintenant: string;
}): string | null {
  const debut = Date.parse(input.debut);
  const fin = Date.parse(input.maintenant);
  if (Number.isNaN(debut) || Number.isNaN(fin)) return null;
  const ms = fin - debut;
  if (ms < SEUIL_DUREE_VISIBLE_MS) return null;

  const secondes = Math.round(ms / 1_000);
  if (secondes < 60) return `${secondes}s`;
  const minutes = Math.floor(secondes / 60);
  const reste = secondes % 60;
  // « 3m » plutôt que « 3m 0s » : le zéro ne dit rien.
  return reste === 0 ? `${minutes}m` : `${minutes}m ${reste}s`;
}

/**
 * Le libellé COMPLET de la ligne, durée comprise.
 *
 * C'est la réponse à une plainte précise : « Thinking » seul ne permet pas de
 * distinguer une pensée de deux secondes d'une pensée de quarante — donc pas
 * de juger l'effort qu'on paie. Claude Code expose le même besoin sous
 * `showTurnDuration` (« Cooked for Nm Ns ») ; ici la durée s'affiche EN COURS,
 * pas seulement à la fin, parce que c'est pendant l'attente qu'on se demande
 * combien de temps ça va durer.
 */
export function resumeDeReflexion(input: {
  readonly debut: string;
  readonly maintenant: string;
}): string {
  const duree = dureeDeReflexion(input);
  return duree === null ? REASONING_SUMMARY : `${REASONING_SUMMARY} · ${duree}`;
}

export { REASONING_ACTIVITY_KIND };

export interface ReasoningBlock {
  /**
   * L'id de l'activité, dérivé de l'événement qui a OUVERT le bloc.
   *
   * Deux raisons, et la seconde a mordu le 02/08 :
   *
   * 1. Il est stable tant que le bloc vit — et c'est tout le mécanisme du
   *    streaming, puisque ré-appender le même id remplace au lieu d'empiler.
   * 2. Il se TRIE au bon endroit. Personne n'écrit `sessionSequence` dans ce
   *    dépôt (le champ n'est que lu), donc `sequence` est absent partout et
   *    l'ordre retombe sur `createdAt` puis, à égalité de milliseconde, sur
   *    l'id. Un id inventé (« reasoning:… ») se rangeait alors par ordre
   *    alphabétique parmi les ids d'événements — une pensée pouvait sauter
   *    par-dessus l'outil qu'elle suivait. En héritant de l'id du premier
   *    delta, la ligne se range exactement là où la pensée a commencé.
   */
  readonly activityId: string;
  readonly text: string;
  /** Longueur déjà émise — sert à décider s'il est temps de ré-émettre. */
  readonly emittedLength: number;
  /**
   * Figés au PREMIER delta du bloc, et jamais retouchés.
   *
   * L'ordre d'affichage se joue sur `sequence` puis `createdAt`. Les bouger à
   * chaque ré-émission ferait sauter la ligne au bas du fil à chaque flux —
   * une réflexion qui double un outil déjà affiché.
   */
  readonly createdAt: string;
  readonly sequence: number | undefined;
  /** Vrai dès qu'on a refusé du texte : la limite doit se VOIR. */
  readonly truncated: boolean;
  /** Combien de caractères la limite a coûtés. Un dépassement se chiffre. */
  readonly droppedChars: number;
}

export function openReasoningBlock(input: {
  /** L'id de l'événement porteur du premier delta du bloc. */
  readonly openingEventId: string;
  readonly createdAt: string;
  readonly sequence: number | undefined;
}): ReasoningBlock {
  return {
    activityId: reasoningActivityId(input.openingEventId),
    text: "",
    emittedLength: 0,
    createdAt: input.createdAt,
    sequence: input.sequence,
    truncated: false,
    droppedChars: 0,
  };
}

/**
 * Ajoute un delta, en s'arrêtant net au plafond.
 *
 * On garde le DÉBUT et on jette la fin : une réflexion se lit du début, et
 * c'est là que le modèle pose son raisonnement. Le compte des caractères
 * refusés est conservé pour que la ligne puisse le dire.
 */
export function appendReasoningDelta(block: ReasoningBlock, delta: string): ReasoningBlock {
  if (delta.length === 0) {
    return block;
  }
  const roomLeft = MAX_REASONING_CHARS - block.text.length;
  if (roomLeft <= 0) {
    return { ...block, truncated: true, droppedChars: block.droppedChars + delta.length };
  }
  if (delta.length <= roomLeft) {
    return { ...block, text: block.text + delta };
  }
  return {
    ...block,
    text: block.text + delta.slice(0, roomLeft),
    truncated: true,
    droppedChars: block.droppedChars + (delta.length - roomLeft),
  };
}

/**
 * Est-il temps de ré-émettre ?
 *
 * Le tout premier caractère passe tout de suite : sans ça, une réflexion plus
 * courte que le seuil n'apparaîtrait qu'à la fermeture du bloc, et les courtes
 * sont fréquentes.
 */
export function shouldFlushReasoning(block: ReasoningBlock): boolean {
  if (block.text.length === 0) {
    return false;
  }
  if (block.emittedLength === 0) {
    return true;
  }
  return block.text.length - block.emittedLength >= REASONING_FLUSH_CHARS;
}

export function markReasoningFlushed(block: ReasoningBlock): ReasoningBlock {
  return { ...block, emittedLength: block.text.length };
}

/**
 * L'id de l'activité, suffixé sur celui de l'événement qui ouvre le bloc.
 *
 * Le suffixe évite de heurter l'id de l'événement lui-même, tout en gardant le
 * même préfixe — donc la même place dans un tri par id.
 */
export function reasoningActivityId(openingEventId: string): string {
  return `${openingEventId}#reasoning`;
}

/**
 * Fabrique l'activité à envoyer. `sequence` n'est posé que si on en a un : une
 * activité SANS sequence se trie avant toutes celles qui en ont, donc en
 * poser un faux la placerait au mauvais endroit, et l'omettre quand le flux en
 * fournit un la ferait remonter en tête du fil.
 */
export function reasoningActivity(input: {
  readonly turnId: TurnId | null;
  readonly block: ReasoningBlock;
  /**
   * L'instant de CETTE émission — l'horodatage de l'événement qui la
   * déclenche, jamais `Date.now()`. La ligne étant ré-émise au fil du flux,
   * la durée monte toute seule à chaque passage.
   */
  readonly maintenant: string;
}): OrchestrationThreadActivity {
  const { block } = input;
  return {
    id: block.activityId as OrchestrationThreadActivity["id"],
    tone: "info",
    kind: REASONING_ACTIVITY_KIND,
    summary: resumeDeReflexion({ debut: block.createdAt, maintenant: input.maintenant }),
    payload: {
      /**
       * Le texte voyage sous le nom `detail`, et ce n'est pas un hasard : le
       * client extrait déjà `payload.detail` pour l'aperçu de ligne et pour le
       * corps repliable (`extractToolDetail`, `buildToolCallExpandedBody`).
       * Sous n'importe quel autre nom, il aurait fallu creuser un second
       * tuyau pour transporter la même chose.
       */
      detail: block.text,
      charCount: block.text.length,
      ...(block.truncated
        ? {
            truncated: true,
            droppedChars: block.droppedChars,
            limit: MAX_REASONING_CHARS,
          }
        : {}),
    },
    turnId: input.turnId,
    ...(block.sequence === undefined ? {} : { sequence: block.sequence }),
    createdAt: block.createdAt,
  } as OrchestrationThreadActivity;
}
