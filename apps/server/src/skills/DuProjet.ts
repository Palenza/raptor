/**
 * LES SKILLS DU PROJET DEMANDÉ — avec l'état du dossier, jamais un vide muet.
 *
 * Trois mondes différents se réduisent au même tableau vide : le projet n'a
 * pas de dossier de skills, il en a un et il est vide, ou il en a un qu'on n'a
 * pas pu ouvrir. Le troisième est un fait sur NOUS ; l'afficher comme « ce
 * projet n'a pas de skills » serait une affirmation sur le projet qu'on n'a
 * pas prouvée.
 *
 * Le lecteur du dossier rend déjà `readable`, donc la lecture ne se refait
 * pas. Le seul appel supplémentaire — savoir si le dossier EXISTE — n'a lieu
 * que quand on n'a pas pu le lire : le chemin sain ne le paie jamais.
 */
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import type * as Path from "effect/Path";

import type { SkillsListProjectResult } from "@t3tools/contracts";
import { discoverProjectClaudeSkills } from "../provider/Drivers/ClaudeSkills.ts";

export const skillsDuProjet = Effect.fn("skillsDuProjet")(function* (
  cwd: string,
): Effect.fn.Return<SkillsListProjectResult, never, FileSystem.FileSystem | Path.Path> {
  const fileSystem = yield* FileSystem.FileSystem;
  const { directory, readable, skills } = yield* discoverProjectClaudeSkills(cwd);
  if (readable) {
    return { directory, state: "found", skills };
  }

  // `exists` peut échouer lui aussi (droits sur un parent) : cet échec-là
  // n'est pas une absence non plus. On retombe donc sur « illisible », le
  // seul des trois états qui n'affirme rien sur le projet.
  const existe = yield* fileSystem.exists(directory).pipe(Effect.orElseSucceed(() => true));
  return { directory, state: existe ? "unreadable" : "absent", skills };
});
