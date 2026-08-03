import { describe, expect, it } from "vite-plus/test";

import {
  cheminLisible,
  filtrerSkills,
  listerSkillsDesProviders,
  projetAffiche,
  resumeDesSkills,
  separerSkills,
} from "./skillsSettings.logic";

const skill = (nom: string, extra: Record<string, unknown> = {}) => ({
  name: nom,
  path: `/skills/${nom}`,
  enabled: true,
  ...extra,
});

const provider = (id: string, skills: ReadonlyArray<unknown>) =>
  ({ instanceId: id, displayName: id, skills }) as never;

describe("listerSkillsDesProviders", () => {
  // LE CAS QUI COMPTE : Enzo a trois comptes Claude qui lisent le MÊME dossier
  // de skills. Sans dédup il verrait chaque skill en triple et croirait à un
  // défaut de l'app.
  it("dédoublonne les skills partagées par plusieurs providers", () => {
    const liste = listerSkillsDesProviders([
      provider("claude-a", [skill("debug-navigateur")]),
      provider("claude-b", [skill("debug-navigateur")]),
      provider("enzo3", [skill("debug-navigateur")]),
    ]);
    expect(liste).toHaveLength(1);
    expect(liste[0]?.name).toBe("debug-navigateur");
  });

  it("garde deux skills de même nom quand leurs CHEMINS diffèrent", () => {
    const liste = listerSkillsDesProviders([
      provider("a", [{ ...skill("usine"), path: "/projet/usine" }]),
      provider("b", [{ ...skill("usine"), path: "/perso/usine" }]),
    ]);
    expect(liste).toHaveLength(2);
  });

  it("trie par nom affiché", () => {
    const liste = listerSkillsDesProviders([
      provider("a", [skill("zulu"), skill("alpha"), skill("mike")]),
    ]);
    expect(liste.map((s) => s.name)).toEqual(["alpha", "mike", "zulu"]);
  });

  it("rend une liste vide sans provider — jamais une exception", () => {
    expect(listerSkillsDesProviders(undefined)).toEqual([]);
    expect(listerSkillsDesProviders([])).toEqual([]);
    expect(listerSkillsDesProviders([provider("a", [])])).toEqual([]);
  });
});

describe("filtrerSkills", () => {
  const skills = listerSkillsDesProviders([
    provider("a", [
      skill("debug-navigateur", { description: "Process OBLIGATOIRE pour tout bug runtime" }),
      skill("usine", { description: "Les 12 lois du mode bombardement" }),
    ]),
  ]);

  it("rend tout quand la recherche est vide", () => {
    expect(filtrerSkills(skills, "   ")).toHaveLength(2);
  });

  it("trouve par nom, sans sensibilité à la casse", () => {
    expect(filtrerSkills(skills, "DEBUG").map((s) => s.name)).toEqual(["debug-navigateur"]);
  });

  // « Une recherche qui cache une correspondance est cassée » — règle reprise
  // d'Hermès. Le mot qu'on a en tête est souvent dans la DESCRIPTION.
  it("trouve aussi par description", () => {
    expect(filtrerSkills(skills, "bombardement").map((s) => s.name)).toEqual(["usine"]);
  });

  it("rend vide quand rien ne correspond — pas la liste entière", () => {
    expect(filtrerSkills(skills, "zzz")).toEqual([]);
  });
});

describe("le chemin remplace une portée à deux sens", () => {
  it("situe la skill par son LIEU, pas par un mot ambigu", () => {
    // Le cas réel : cette skill s'affichait « project » alors qu'elle vit
    // dans le dossier de compte. « project » au sens du code, « mon projet »
    // au sens du lecteur.
    expect(cheminLisible("/Users/enzo/.claude/skills/raptor-outillage/SKILL.md")).toBe(
      "enzo › raptor-outillage",
    );
    expect(cheminLisible("/Users/enzo/Documents/Palenza/.claude/skills/usine/SKILL.md")).toBe(
      "Palenza › usine",
    );
  });

  it("ne rend jamais une chaîne vide, même sur un chemin nu", () => {
    // Un identifiant tronqué au point de disparaître vaut le mensonge qu'il
    // remplace.
    expect(cheminLisible("ma-skill")).toBe("ma-skill");
    expect(cheminLisible("/skills/ma-skill/SKILL.md")).toBe("ma-skill");
  });
});

describe("projetAffiche — quel dossier le panneau interroge", () => {
  const palenza = {
    environmentId: "local",
    id: "p-palenza",
    title: "Palenza",
    workspaceRoot: "/Users/enzo/Documents/Palenza",
    updatedAt: "2026-08-01T10:00:00.000Z",
  };
  const raptor = {
    environmentId: "local",
    id: "p-raptor",
    title: "Raptor",
    workspaceRoot: "/Users/enzo/Documents/t3code",
    updatedAt: "2026-08-03T10:00:00.000Z",
  };
  const fil = {
    environmentId: "local",
    id: "t-1",
    projectId: "p-palenza",
    worktreePath: null,
  };

  it("suit le DERNIER fil ouvert, pas le projet le plus récent", () => {
    // Le cas qui compte : Raptor a bougé plus récemment, mais Enzo regarde
    // Palenza. Prendre le plus récent montrerait les skills d'un autre projet
    // sans jamais le dire.
    const vu = projetAffiche({
      derniereCle: "local:t-1",
      fils: [fil],
      projets: [palenza, raptor],
    });
    expect(vu).toEqual({
      environmentId: "local",
      titre: "Palenza",
      cwd: "/Users/enzo/Documents/Palenza",
      source: "fil",
    });
  });

  it("prend le dossier de l'ARBRE DE TRAVAIL quand le fil en a un", () => {
    // C'est là que l'agent tourne, donc là que ses skills se chargent. Montrer
    // celles de la racine serait montrer un autre dossier que l'exécuté.
    const vu = projetAffiche({
      derniereCle: "local:t-1",
      fils: [{ ...fil, worktreePath: "/tmp/wt-skills" }],
      projets: [palenza],
    });
    expect(vu?.cwd).toBe("/tmp/wt-skills");
  });

  it("coupe la clé au PREMIER deux-points — un id de fil peut en contenir", () => {
    const vu = projetAffiche({
      derniereCle: "local:t:1",
      fils: [{ ...fil, id: "t:1" }],
      projets: [palenza],
    });
    expect(vu?.titre).toBe("Palenza");
  });

  it("se rabat sur le projet le plus récent, et le DIT", () => {
    const vu = projetAffiche({ derniereCle: null, fils: [], projets: [palenza, raptor] });
    expect(vu).toEqual({
      environmentId: "local",
      titre: "Raptor",
      cwd: "/Users/enzo/Documents/t3code",
      source: "projet-le-plus-recent",
    });
  });

  it("se rabat AUSSI quand la clé pointe un fil disparu", () => {
    // Une clé survit à la suppression de son fil : sans ce garde, on
    // interrogerait un projet fantôme.
    const vu = projetAffiche({
      derniereCle: "local:t-mort",
      fils: [fil],
      projets: [palenza, raptor],
    });
    expect(vu?.source).toBe("projet-le-plus-recent");
  });

  it("ne confond pas deux environnements qui portent le même id de fil", () => {
    const vu = projetAffiche({
      derniereCle: "distant:t-1",
      fils: [fil],
      projets: [palenza],
    });
    expect(vu?.source).toBe("projet-le-plus-recent");
  });

  it("rend null quand il n'y a aucun projet — jamais une exception", () => {
    expect(projetAffiche({ derniereCle: "local:t-1", fils: [fil], projets: [] })).toBeNull();
    expect(projetAffiche({ derniereCle: undefined, fils: [], projets: [] })).toBeNull();
  });
});

describe("separerSkills — deux sources, jamais un seul compte", () => {
  const duProjet = [
    { name: "usine", path: "/Palenza/.claude/skills/usine/SKILL.md", enabled: true },
    { name: "chaines", path: "/Palenza/.claude/skills/chaines/SKILL.md", enabled: true },
  ];

  it("range la skill de compte en globale et celle du projet à part", () => {
    const separees = separerSkills({
      duProjet,
      providers: [
        provider("claude-a", [
          { ...skill("raptor-outillage"), path: "/Users/enzo/.claude/skills/x", scope: "user" },
        ]),
      ],
    });
    expect(separees.projet.map((s) => s.name)).toEqual(["chaines", "usine"]);
    expect(separees.globales.map((s) => s.name)).toEqual(["raptor-outillage"]);
    expect(separees.autres).toEqual([]);
  });

  it("ne compte JAMAIS deux fois la même skill", () => {
    // Quand le dossier de travail du serveur EST le projet affiché, la même
    // skill arrive par les deux chemins. La compter deux fois gonflerait le
    // seul nombre que le panneau existe pour dire.
    const separees = separerSkills({
      duProjet,
      providers: [
        provider("claude-a", [
          { ...skill("usine"), path: "/Palenza/.claude/skills/usine/SKILL.md", scope: "project" },
        ]),
      ],
    });
    expect(separees.projet).toHaveLength(2);
    expect(separees.globales).toEqual([]);
    expect(separees.autres).toEqual([]);
  });

  it("n'invente pas une provenance : portée vide ou de projet → « ailleurs »", () => {
    // Ces deux-là existent bel et bien sur le disque du serveur. Les ranger en
    // « globales » leur inventerait un dossier de compte ; les jeter les
    // cacherait à qui vient justement voir ses skills.
    const separees = separerSkills({
      duProjet: [],
      providers: [
        provider("claude-a", [
          { ...skill("sans-portee"), path: "/ailleurs/a" },
          {
            ...skill("dun-autre-projet"),
            path: "/autre-projet/.claude/skills/b",
            scope: "project",
          },
        ]),
      ],
    });
    expect(separees.globales).toEqual([]);
    expect(separees.autres.map((s) => s.name)).toEqual(["dun-autre-projet", "sans-portee"]);
  });

  it("accepte « personal » comme portée de compte, casse et espaces comprises", () => {
    const separees = separerSkills({
      duProjet: [],
      providers: [provider("codex", [{ ...skill("perso"), scope: " Personal " }])],
    });
    expect(separees.globales.map((s) => s.name)).toEqual(["perso"]);
  });

  it("ne casse pas sans provider ni sans skill de projet", () => {
    expect(separerSkills({ duProjet: [], providers: undefined })).toEqual({
      projet: [],
      globales: [],
      autres: [],
    });
  });
});

describe("resumeDesSkills — un compte qui dit sur quoi il porte", () => {
  const groupes = (projet: number, globales: number, autres: number) => ({
    projet: Array.from({ length: projet }, (_, i) => skill(`p${i}`)),
    globales: Array.from({ length: globales }, (_, i) => skill(`g${i}`)),
    autres: Array.from({ length: autres }, (_, i) => skill(`a${i}`)),
  });

  it("remplace le « 1 sur 1 » qui laissait croire que c'était tout", () => {
    expect(resumeDesSkills(groupes(19, 1, 0), "connue")).toBe("19 dans ce projet · 1 globale");
  });

  it("accorde le pluriel des globales", () => {
    expect(resumeDesSkills(groupes(0, 4, 0), "connue")).toBe("0 dans ce projet · 4 globales");
  });

  it("dit zéro plutôt que de se taire", () => {
    expect(resumeDesSkills(groupes(0, 0, 0), "connue")).toBe("0 dans ce projet · 0 globale");
  });

  it("nomme le troisième groupe seulement quand il existe", () => {
    expect(resumeDesSkills(groupes(2, 1, 3), "connue")).toBe(
      "2 dans ce projet · 1 globale · 3 hors de ce projet",
    );
  });

  // ZÉRO COMPTÉ ≠ ZÉRO REÇU. Pendant l'attente et après un échec, la liste du
  // projet est vide pour une raison qui n'a rien à voir avec le projet.
  // « 0 dans ce projet » ferait passer la panne pour une mesure.
  it("n'annonce AUCUN compte de projet tant que la lecture n'a pas conclu", () => {
    expect(resumeDesSkills(groupes(0, 1, 0), "en-cours")).toBe(
      "projet en cours de lecture · 1 globale",
    );
    expect(resumeDesSkills(groupes(0, 1, 0), "echouee")).toBe("projet non lu · 1 globale");
  });

  it("continue de compter les globales quand le projet n'a pas répondu", () => {
    // Elles, on les a bien reçues : les taire serait l'erreur symétrique.
    expect(resumeDesSkills(groupes(0, 3, 0), "echouee")).toBe("projet non lu · 3 globales");
  });
});
