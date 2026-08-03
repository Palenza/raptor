/**
 * LES SKILLS D'UN PROJET — demandées pour un cwd, jamais devinées.
 *
 * L'instantané du provider (`ServerProvider.skills`) découvre depuis le
 * dossier de travail du SERVEUR. C'est juste pour les skills de COMPTE, qui
 * ne dépendent que du `CLAUDE_CONFIG_DIR` de l'instance — et faux pour celles
 * d'un projet, qui vivent dans le projet et changent à chaque fil ouvert.
 *
 * D'où cette requête : l'appelant dit QUEL projet, le serveur lit
 * `<cwd>/.claude/skills`. Rien à voir avec un compte : ce dossier est le même
 * quelle que soit l'instance qui le chargera.
 */
import * as Schema from "effect/Schema";

import { TrimmedNonEmptyString } from "./baseSchemas.ts";
import { ServerProviderSkill } from "./server.ts";

export const SkillsListProjectInput = Schema.Struct({
  cwd: TrimmedNonEmptyString,
});
export type SkillsListProjectInput = typeof SkillsListProjectInput.Type;

/**
 * L'état du dossier — parce que « aucune skill » a trois causes distinctes et
 * qu'une seule d'entre elles est un fait sur le PROJET.
 *
 *  - `found` — le dossier est là. Zéro skill dedans veut alors dire zéro.
 *  - `absent` — le projet n'a pas de `.claude/skills`. Normal, à dire tel quel.
 *  - `unreadable` — le dossier existe et on n'a PAS PU le lire. « On n'a pas
 *    trouvé » est un fait sur nous ; l'écrire « il n'y en a pas » serait une
 *    affirmation sur le projet qu'on n'a pas prouvée.
 */
export const SkillsDirectoryState = Schema.Literals(["found", "absent", "unreadable"]);
export type SkillsDirectoryState = typeof SkillsDirectoryState.Type;

export const SkillsListProjectResult = Schema.Struct({
  /** Le dossier RÉELLEMENT scanné — l'affirmation se vérifie à l'œil. */
  directory: TrimmedNonEmptyString,
  state: SkillsDirectoryState,
  skills: Schema.Array(ServerProviderSkill),
});
export type SkillsListProjectResult = typeof SkillsListProjectResult.Type;
