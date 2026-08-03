import type { ServerProviderSkill } from "@t3tools/contracts";
import { useMemo, useState } from "react";

import { useProjects, useServerConfigs, useThreadShells } from "../../state/entities";
import { useEnvironmentQuery } from "../../state/query";
import { projectSkills } from "../../state/skills";
import { useUiStateStore } from "../../uiStateStore";
import { Input } from "../ui/input";
import { SettingsPageContainer, SettingsSection } from "./settingsLayout";
import {
  cheminLisible,
  filtrerSkills,
  projetAffiche,
  resumeDesSkills,
  separerSkills,
  type LectureDuProjet,
  type SkillListee,
} from "./skillsSettings.logic";

const AUCUNE_SKILL: ReadonlyArray<ServerProviderSkill> = [];

/**
 * VOIR SES SKILLS — celles du PROJET, plus celles du compte, jamais mélangées.
 *
 * La première version affichait l'instantané du provider, découvert depuis le
 * dossier de travail du SERVEUR. Sur la machine du fondateur ça donnait « 1
 * sur 1 » pendant que le projet ouvert en avait 19 : un compte exact sur une
 * matière fausse, et un panneau qui l'avouait en petits caractères au lieu de
 * le corriger.
 *
 * Ce que le panneau fait maintenant : il résout le projet AFFICHÉ (le dernier
 * fil ouvert, à défaut le projet le plus récent), demande à SON environnement
 * les skills de `<projet>/.claude/skills`, et les montre à côté — jamais
 * fondues avec — celles du dossier de compte. Chaque nombre dit sur quoi il
 * porte.
 *
 * Toujours en lecture seule : l'activation par skill exigerait d'écrire
 * `enabled` côté serveur, un second chantier qu'on ne mélange pas à celui-ci.
 */
export function SkillsSettingsPanel() {
  const serverConfigs = useServerConfigs();
  const projets = useProjects();
  const fils = useThreadShells();
  const derniereCle = useUiStateStore((state) => state.lastOpenedThreadKey);
  const [recherche, setRecherche] = useState("");

  const projet = useMemo(
    () => projetAffiche({ derniereCle, fils, projets }),
    [derniereCle, fils, projets],
  );

  const requete = useEnvironmentQuery(
    projet === null
      ? null
      : projectSkills({ environmentId: projet.environmentId, input: { cwd: projet.cwd } }),
  );

  // Les skills de COMPTE viennent de l'environnement qui héberge le projet
  // regardé, pas de l'environnement principal : sur une machine distante, ce
  // n'est ni le même disque ni le même dossier de compte.
  const providers =
    projet === null ? undefined : serverConfigs.get(projet.environmentId)?.providers;

  const separees = useMemo(
    () => separerSkills({ duProjet: requete.data?.skills ?? AUCUNE_SKILL, providers }),
    [requete.data, providers],
  );

  const vues = useMemo(
    () => ({
      projet: filtrerSkills(separees.projet, recherche),
      globales: filtrerSkills(separees.globales, recherche),
      autres: filtrerSkills(separees.autres, recherche),
    }),
    [separees, recherche],
  );
  const filtre = recherche.trim().length > 0;
  const totalVu = vues.projet.length + vues.globales.length + vues.autres.length;
  // Une liste vide parce qu'on ATTEND, ou parce qu'on a ÉCHOUÉ, n'est pas une
  // mesure. Seul `data` prouve qu'on a regardé.
  const lecture: LectureDuProjet =
    requete.data !== null ? "connue" : requete.error !== null ? "echouee" : "en-cours";

  return (
    <SettingsPageContainer>
      <SettingsSection title="Skills">
        <div className="grid gap-3">
          <p className="text-muted-foreground text-sm">
            Les skills disponibles pour le projet affiché. Invocables dans le chat avec{" "}
            <code className="rounded bg-muted px-1 py-0.5 text-xs">$nom-de-skill</code>. Cette vue
            est en lecture seule : l&apos;activation par skill viendra ensuite.
          </p>

          {projet === null ? (
            <p className="text-muted-foreground text-sm">
              Aucun projet ouvert — ajoute un projet pour voir ses skills. Celles de ton compte
              apparaîtront ici en même temps.
            </p>
          ) : (
            <>
              {/* QUEL PROJET, ET PAR QUEL CHEMIN ON L'A CHOISI. Le titre seul
                  laisserait croire à une sélection ; le chemin, lui, se vérifie
                  à l'œil. */}
              <p className="text-muted-foreground text-xs">
                {projet.source === "fil" ? "Projet du dernier fil ouvert" : "Projet le plus récent"}{" "}
                : <span className="text-foreground">{projet.titre}</span>{" "}
                <span title={projet.cwd}>— {projet.cwd}</span>
              </p>

              <Input
                value={recherche}
                onChange={(event) => setRecherche(event.target.value)}
                placeholder="Chercher une skill…"
                aria-label="Chercher une skill"
              />

              {/* Un compte VIDE et un compte FILTRÉ ne disent pas la même
                  chose : le premier est un état du système, le second un état
                  de ta recherche. */}
              <p className="text-muted-foreground text-xs">
                {filtre
                  ? `${totalVu} correspondance${totalVu > 1 ? "s" : ""} — ${resumeDesSkills(separees, lecture)}`
                  : resumeDesSkills(separees, lecture)}
              </p>

              <GroupeDeSkills
                titre="Dans ce projet"
                // Le compte du groupe est une affirmation lui aussi : tant que
                // la lecture n'a pas conclu, il n'y a rien à annoncer.
                compte={lecture === "connue" ? String(vues.projet.length) : "—"}
                skills={vues.projet}
                vide={
                  filtre ? (
                    `Aucune skill de ce projet ne correspond à « ${recherche} ».`
                  ) : (
                    <EtatDuDossierDuProjet
                      chargement={requete.isPending}
                      // Une lecture plus ancienne reste une lecture : si on a
                      // déjà la réponse, un rafraîchissement raté ne l'efface
                      // pas et ne doit pas prendre sa place à l'écran.
                      erreur={requete.data === null ? requete.error : null}
                      etat={requete.data?.state}
                      dossier={requete.data?.directory ?? null}
                    />
                  )
                }
              />

              <GroupeDeSkills
                titre="Globales — ton compte"
                skills={vues.globales}
                vide={
                  filtre
                    ? `Aucune skill de compte ne correspond à « ${recherche} ».`
                    : "Aucune skill dans le dossier de skills de ton compte."
                }
              />

              {/* Groupe caché tant qu'il est vide : dans le cas courant il
                  n'existe pas, et une section « 0 » permanente ferait du bruit
                  pour un cas que personne ne rencontre. Quand il est là, il
                  compte pour quelque chose — ce sont des skills réelles que le
                  serveur voit et que ce projet ne charge pas. */}
              {separees.autres.length > 0 ? (
                <GroupeDeSkills
                  titre="Hors de ce projet"
                  aide="Trouvées sous le dossier de travail du serveur, qui n'est pas ce projet. Elles ne se chargent pas ici."
                  skills={vues.autres}
                  vide={`Aucune ne correspond à « ${recherche} ».`}
                />
              ) : null}
            </>
          )}
        </div>
      </SettingsSection>
    </SettingsPageContainer>
  );
}

/**
 * POURQUOI IL N'Y EN A AUCUNE — trois causes, trois phrases.
 *
 * « Aucune skill » couvre un dossier absent, un dossier vide et un dossier
 * qu'on n'a pas pu ouvrir. Seule la deuxième est un fait sur le projet ; dire
 * la troisième comme les autres reviendrait à affirmer sur le projet ce qu'on
 * n'a mesuré que sur nous.
 */
function EtatDuDossierDuProjet(props: {
  readonly chargement: boolean;
  readonly erreur: string | null;
  readonly etat: "found" | "absent" | "unreadable" | undefined;
  readonly dossier: string | null;
}) {
  if (props.erreur !== null) {
    return <>On n&apos;a pas pu interroger ce projet : {props.erreur}</>;
  }
  if (props.chargement || props.etat === undefined) {
    return <>Lecture du dossier de skills du projet…</>;
  }
  if (props.etat === "absent") {
    return (
      <>
        Ce projet n&apos;a pas de dossier <code className="text-xs">.claude/skills</code>. Crée-le
        pour y ranger des skills propres au projet.
      </>
    );
  }
  if (props.etat === "unreadable") {
    return (
      <>On n&apos;a pas pu lire {props.dossier} — on ne sait donc pas ce qu&apos;il contient.</>
    );
  }
  return <>Le dossier {props.dossier} est là, et il ne contient aucune skill.</>;
}

function GroupeDeSkills(props: {
  readonly titre: string;
  readonly aide?: string;
  readonly compte?: string;
  readonly skills: ReadonlyArray<SkillListee>;
  readonly vide: React.ReactNode;
}) {
  return (
    <div className="grid gap-2">
      <div className="grid gap-0.5">
        <h3 className="font-medium text-foreground text-sm">
          {props.titre}
          <span className="ml-2 font-normal text-muted-foreground text-xs">
            {props.compte ?? String(props.skills.length)}
          </span>
        </h3>
        {props.aide ? <p className="text-muted-foreground text-xs">{props.aide}</p> : null}
      </div>
      {props.skills.length === 0 ? (
        <p className="text-muted-foreground text-sm">{props.vide}</p>
      ) : (
        <ul className="grid gap-2">
          {props.skills.map((skill) => (
            // La CLÉ est le chemin : c'est lui qui identifie une skill sur le
            // disque, et deux skills de même nom venant de deux dossiers sont
            // deux entrées distinctes.
            <li
              key={skill.path}
              className="grid gap-1 rounded-lg border border-border/55 px-3 py-2.5"
            >
              <div className="flex items-baseline justify-between gap-3">
                <span className="font-medium text-foreground text-sm">
                  {skill.displayName ?? skill.name}
                </span>
                {/* La PORTÉE se lisait « project » pour une skill du dossier de
                    compte : techniquement le découvreur l'avait bien trouvée
                    sous `<cwd>/.claude/skills`, mais « project » se lit « mon
                    projet ». Le chemin ne laisse aucune place au malentendu. */}
                <span
                  className="shrink-0 truncate text-muted-foreground text-xs"
                  title={skill.path}
                >
                  {cheminLisible(skill.path)}
                </span>
              </div>
              {skill.description ? (
                <p className="text-muted-foreground text-xs leading-5">{skill.description}</p>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
