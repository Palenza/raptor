/**
 * ClaudeSkills — filesystem discovery of Claude Code skills for the `$` picker.
 *
 * Claude Code loads skills from `<config dir>/skills` (user scope) and
 * `<cwd>/.claude/skills` (project scope), one directory per skill with a
 * `SKILL.md` carrying YAML frontmatter. The Agent SDK init handshake surfaces
 * skills only as slash commands without their filesystem paths, so the
 * provider snapshot scans the same locations directly, mirroring how the
 * Codex app-server reports its skills.
 *
 * @module provider/Drivers/ClaudeSkills
 */
import * as NodeOS from "node:os";

import type { ClaudeSettings, ServerProviderSkill } from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import { parse as parseYamlDocument } from "yaml";

import { expandHomePath } from "../../pathExpansion.ts";

type ClaudeSkillScope = "user" | "project";

const FRONTMATTER_PATTERN = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/;

type SkillFrontmatter =
  | { readonly kind: "missing" }
  | { readonly kind: "malformed" }
  | { readonly kind: "parsed"; readonly name?: string; readonly description?: string };

/** Les seules clés qu'on sait relire à la main. Tout le reste attend le YAML. */
const CHAMPS_RATTRAPES = new Set(["name", "description"]);

function sansGuillemets(valeur: string): string {
  const premier = valeur.at(0);
  if (valeur.length >= 2 && (premier === '"' || premier === "'") && valeur.endsWith(premier)) {
    return valeur.slice(1, -1);
  }
  return valeur;
}

/**
 * LE RATTRAPAGE — mesuré, pas supposé.
 *
 * Le YAML strict refuse un scalaire nu qui contient « : » (un deux-points
 * suivi d'une espace). Or c'est la ponctuation NORMALE d'une description
 * française : « … depuis la conversation : SKILL.md, références… ». Sur les 18
 * skills du projet Palenza, SIX tombaient là-dessus — `capturer-skill`,
 * `deslop-copy`, `garde-honnetete`, `livraison-propre`, `verifier-palenza`,
 * `video-comprehension` — toutes rejetées avec « Nested mappings are not
 * allowed in compact mappings ».
 *
 * Le commentaire qui justifiait de les jeter disait « Claude Code ne les
 * chargera pas non plus ». C'est FAUX, et c'est vérifiable : Claude Code les
 * charge, avec exactement cette description. On cachait donc un tiers des
 * skills d'un projet à qui vient précisément les voir — sans un mot.
 *
 * Le rattrapage reste étroit : uniquement après un échec du YAML, uniquement
 * `name` et `description`, uniquement en colonne 0, et la valeur est tout ce
 * qui suit le PREMIER deux-points. Un frontmatter qui ne porte aucune de ces
 * deux clés reste « malformed » et reste jeté.
 */
function rattraperFrontmatter(bloc: string): SkillFrontmatter {
  let name = "";
  let description = "";
  for (const ligne of bloc.split(/\r?\n/)) {
    // Une ligne indentée appartient à une structure imbriquée — c'est-à-dire
    // exactement ce qu'on ne sait plus lire. On ne la devine pas.
    if (/^\s/.test(ligne)) continue;
    const coupure = ligne.indexOf(":");
    if (coupure <= 0) continue;
    const cle = ligne.slice(0, coupure).trim().toLowerCase();
    if (!CHAMPS_RATTRAPES.has(cle)) continue;
    const valeur = sansGuillemets(ligne.slice(coupure + 1).trim()).trim();
    if (cle === "name") name = valeur;
    else description = valeur;
  }
  if (!name && !description) {
    return { kind: "malformed" };
  }
  return {
    kind: "parsed",
    ...(name ? { name } : {}),
    ...(description ? { description } : {}),
  };
}

function parseSkillFrontmatter(contents: string): SkillFrontmatter {
  const match = FRONTMATTER_PATTERN.exec(contents);
  if (!match) {
    return { kind: "missing" };
  }

  const bloc = match[1] ?? "";
  let parsed: unknown;
  try {
    parsed = parseYamlDocument(bloc);
  } catch {
    return rattraperFrontmatter(bloc);
  }
  if (typeof parsed !== "object" || parsed === null) {
    return rattraperFrontmatter(bloc);
  }

  const record = parsed as Record<string, unknown>;
  const name = typeof record.name === "string" ? record.name.trim() : "";
  const description = typeof record.description === "string" ? record.description.trim() : "";
  return {
    kind: "parsed",
    ...(name ? { name } : {}),
    ...(description ? { description } : {}),
  };
}

/**
 * Resolve the Claude config directory the CLI would use, matching the
 * precedence the spawned CLI sees: the instance's `homePath` (exported as
 * `CLAUDE_CONFIG_DIR` by `makeClaudeEnvironment`), then a `CLAUDE_CONFIG_DIR`
 * already present in the process environment, then `~/.claude`.
 */
const resolveClaudeConfigDirPath = Effect.fn("resolveClaudeConfigDirPath")(function* (
  config: Pick<ClaudeSettings, "homePath">,
  environment: NodeJS.ProcessEnv,
  cwd?: string,
): Effect.fn.Return<string, never, Path.Path> {
  const path = yield* Path.Path;
  const homePath = config.homePath.trim();
  if (homePath.length > 0) {
    return path.resolve(expandHomePath(homePath));
  }
  // No tilde expansion here: the spawned CLI receives this env var verbatim
  // (env vars are never shell-expanded), so a literal `~` must stay literal
  // for discovery to scan the same directory the runtime would. A relative
  // value is resolved against the workspace cwd — the subprocess's own cwd —
  // for the same reason.
  const environmentConfigDir = environment.CLAUDE_CONFIG_DIR?.trim() ?? "";
  if (environmentConfigDir.length > 0) {
    return cwd ? path.resolve(cwd, environmentConfigDir) : path.resolve(environmentConfigDir);
  }
  return path.join(NodeOS.homedir(), ".claude");
});

/**
 * Read one skills root — one directory per skill, each holding a `SKILL.md`.
 *
 * Best-effort by design: an unreadable root yields nothing and a malformed
 * skill is skipped, so a broken directory never degrades the caller.
 *
 * `readable` accompagne la liste et n'est PAS décoratif : sans lui, « je n'ai
 * pas pu ouvrir le dossier » et « le dossier n'a aucune skill » rendent le
 * même tableau vide. Le provider s'en moque — il veut ce qui charge. Le
 * panneau, lui, doit dire lequel des deux, et il ne peut pas le redéduire.
 */
export const scanClaudeSkillsRoot = Effect.fn("scanClaudeSkillsRoot")(function* (
  directory: string,
  scope: ClaudeSkillScope,
): Effect.fn.Return<
  { readonly readable: boolean; readonly skills: ReadonlyArray<ServerProviderSkill> },
  never,
  FileSystem.FileSystem | Path.Path
> {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const entries = yield* fileSystem
    .readDirectory(directory)
    .pipe(Effect.orElseSucceed((): ReadonlyArray<string> | undefined => undefined));
  if (entries === undefined) {
    return { readable: false, skills: [] };
  }

  const skills: Array<ServerProviderSkill> = [];
  for (const entry of [...entries].sort()) {
    const skillPath = path.join(directory, entry, "SKILL.md");
    const contents = yield* fileSystem
      .readFileString(skillPath)
      .pipe(Effect.orElseSucceed(() => undefined));
    if (contents === undefined) {
      continue;
    }

    const frontmatter = parseSkillFrontmatter(contents);
    // `malformed` ne veut plus dire « le YAML a échoué » mais « même le
    // rattrapage n'a trouvé ni `name` ni `description` ». La justification
    // d'origine — « Claude Code ne la chargera pas non plus » — était fausse
    // pour le cas courant et coûtait six skills sur dix-huit ; voir
    // `rattraperFrontmatter`. Ce qui tombe ici n'a vraiment rien à montrer.
    if (frontmatter.kind === "malformed") {
      continue;
    }

    const name = (frontmatter.kind === "parsed" ? frontmatter.name : undefined) ?? entry.trim();
    if (!name) {
      continue;
    }

    skills.push({
      name,
      path: skillPath,
      enabled: true,
      scope,
      ...(frontmatter.kind === "parsed" && frontmatter.description
        ? { description: frontmatter.description }
        : {}),
    });
  }
  return { readable: true, skills };
});

/**
 * Les skills d'un PROJET — `<cwd>/.claude/skills`, et rien d'autre.
 *
 * Séparée de `discoverClaudeSkills` parce qu'elle ne dépend d'AUCUN compte :
 * ce dossier est le même quel que soit le `CLAUDE_CONFIG_DIR` de l'instance
 * qui le lira. La découverte du panneau Skills passe par ici, avec le cwd du
 * projet AFFICHÉ — pas celui du serveur.
 */
export const discoverProjectClaudeSkills = Effect.fn("discoverProjectClaudeSkills")(function* (
  cwd: string,
): Effect.fn.Return<
  {
    readonly directory: string;
    readonly readable: boolean;
    readonly skills: ReadonlyArray<ServerProviderSkill>;
  },
  never,
  FileSystem.FileSystem | Path.Path
> {
  const path = yield* Path.Path;
  const directory = path.join(cwd, ".claude", "skills");
  const { readable, skills } = yield* scanClaudeSkillsRoot(directory, "project");
  return { directory, readable, skills };
});

/**
 * Enumerate Claude Code skills from the user config dir and the workspace.
 * Discovery is best-effort: unreadable roots and malformed skill entries are
 * skipped so a broken skill never degrades the provider snapshot. On name
 * collisions the project-scoped skill wins, matching Claude Code's
 * most-specific-wins resolution.
 */
export const discoverClaudeSkills = Effect.fn("discoverClaudeSkills")(function* (
  config: Pick<ClaudeSettings, "homePath">,
  cwd?: string,
  environment?: NodeJS.ProcessEnv,
): Effect.fn.Return<ReadonlyArray<ServerProviderSkill>, never, FileSystem.FileSystem | Path.Path> {
  const path = yield* Path.Path;
  const configDirPath = yield* resolveClaudeConfigDirPath(config, environment ?? process.env, cwd);

  const userDirectory = path.join(configDirPath, "skills");
  // `cwd` truthy et pas seulement défini : une chaîne vide donnerait un chemin
  // RELATIF (`.claude/skills`), donc un dossier qui dépend du répertoire
  // courant du processus. C'était déjà le garde d'origine, il reste.
  const projectDirectory = cwd ? path.join(cwd, ".claude", "skills") : undefined;
  const roots: ReadonlyArray<{ directory: string; scope: ClaudeSkillScope }> = [
    { directory: userDirectory, scope: "user" },
    // LE MÊME DOSSIER NE PEUT PAS ÊTRE DEUX PORTÉES.
    //
    // Quand le cwd est le home et le dossier de config `~/.claude`, les deux
    // racines tombent sur le MÊME chemin — et comme la racine projet passe en
    // second, elle réétiquetait toutes les skills de compte en « project ».
    // C'est ce qui s'affichait sur la machine du fondateur : une skill de
    // `~/.claude/skills` présentée comme celle de son projet. Un doublon
    // silencieux qui MENT sur la provenance, jamais un simple gaspillage de
    // scan.
    ...(projectDirectory !== undefined && projectDirectory !== userDirectory
      ? [{ directory: projectDirectory, scope: "project" as const }]
      : []),
  ];

  const skillsByName = new Map<string, ServerProviderSkill>();
  for (const root of roots) {
    // L'instantané du provider veut ce qui CHARGE : une racine illisible n'y
    // change rien, elle n'apporte simplement aucune skill.
    const { skills } = yield* scanClaudeSkillsRoot(root.directory, root.scope);
    for (const skill of skills) {
      skillsByName.set(skill.name, skill);
    }
  }

  return [...skillsByName.values()].sort((left, right) => left.name.localeCompare(right.name));
});
