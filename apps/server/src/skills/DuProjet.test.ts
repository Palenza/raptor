import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";

import { skillsDuProjet } from "./DuProjet.ts";

const ecrireSkill = Effect.fn(function* (dossierSkills: string, nom: string, contenu: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const dossier = path.join(dossierSkills, nom);
  yield* fs.makeDirectory(dossier, { recursive: true });
  yield* fs.writeFileString(path.join(dossier, "SKILL.md"), contenu);
});

it.layer(NodeServices.layer)("skillsDuProjet", (it) => {
  it.effect("rend les skills du projet demandé — pas celles du serveur", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const tempDir = yield* fs.makeTempDirectoryScoped({ prefix: "t3-skills-projet-" });
      const projet = path.join(tempDir, "Palenza");

      yield* ecrireSkill(
        path.join(projet, ".claude", "skills"),
        "usine",
        ["---", "name: usine", "description: Les 12 lois.", "---"].join("\n"),
      );

      const vu = yield* skillsDuProjet(projet);

      assert.equal(vu.state, "found");
      assert.equal(vu.directory, path.join(projet, ".claude", "skills"));
      assert.deepEqual(
        vu.skills.map((skill) => skill.name),
        ["usine"],
      );
      assert.equal(vu.skills[0]?.scope, "project");
    }),
  );

  // LES TROIS VIDES NE SE VALENT PAS. Sans cette distinction, « ce projet n'a
  // pas de skills » se dirait aussi bien quand on n'a rien pu lire — une
  // affirmation sur le projet tirée d'une panne chez nous.
  it.effect("dit « absent » quand le projet n'a pas de dossier de skills", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const tempDir = yield* fs.makeTempDirectoryScoped({ prefix: "t3-skills-projet-" });
      const projet = path.join(tempDir, "sans-skills");
      yield* fs.makeDirectory(projet, { recursive: true });

      const vu = yield* skillsDuProjet(projet);

      assert.equal(vu.state, "absent");
      assert.deepEqual(vu.skills, []);
    }),
  );

  it.effect("dit « found » quand le dossier est là et vide", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const tempDir = yield* fs.makeTempDirectoryScoped({ prefix: "t3-skills-projet-" });
      const projet = path.join(tempDir, "dossier-vide");
      yield* fs.makeDirectory(path.join(projet, ".claude", "skills"), { recursive: true });

      const vu = yield* skillsDuProjet(projet);

      assert.equal(vu.state, "found");
      assert.deepEqual(vu.skills, []);
    }),
  );

  it.effect("dit « unreadable » quand le dossier existe et refuse la lecture", () =>
    Effect.gen(function* () {
      // root traverse un dossier à 0o000 : le cas n'est pas OBSERVABLE là, et
      // forcer l'assertion ferait échouer un CI qui tourne en root pour une
      // raison qui n'a rien à voir avec le code testé.
      if (process.getuid?.() === 0) return;
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const tempDir = yield* fs.makeTempDirectoryScoped({ prefix: "t3-skills-projet-" });
      const projet = path.join(tempDir, "interdit");
      const dossier = path.join(projet, ".claude", "skills");
      yield* fs.makeDirectory(dossier, { recursive: true });
      // 0o000 : le dossier EST là, et `readDirectory` échoue. C'est le seul
      // des trois cas où l'on ne sait rien du projet.
      yield* fs.chmod(dossier, 0o000);

      const vu = yield* skillsDuProjet(projet);
      yield* fs.chmod(dossier, 0o700).pipe(Effect.ignore);

      assert.equal(vu.state, "unreadable");
      assert.deepEqual(vu.skills, []);
    }),
  );
});
