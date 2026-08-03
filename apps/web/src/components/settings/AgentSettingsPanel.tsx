/**
 * RÉGLAGES → AGENT : ce que font les agents, et non avec quoi ils se
 * connectent.
 *
 * La coupure est celle du fondateur (03/08) : « Provider = avec quoi tu te
 * connectes, Claude Code, Codex. Agent = tout ce qui contient et qui est en
 * rapport avec les agents. » Un compte se branche une fois ; son comportement
 * se règle sans arrêt. Les mélanger obligeait à traverser une liste de
 * comptes pour trouver un mode d'exécution, et noyait deux réglages lourds de
 * conséquences au milieu du fourre-tout « General ».
 *
 * Hermès a tranché pareil : sa page « Model » porte le modèle, ses défauts et
 * ses modèles auxiliaires ; « Providers » est une entrée séparée.
 *
 * ── Ce que cette page NE contient pas ────────────────────────────────────
 *
 * Les huit rôles auxiliaires d'Hermès (vision, extraction web, compaction,
 * recherche de skill, auto-approbation, routage MCP, titres, revue d'usage).
 * Raptor n'en câble que DEUX, parce qu'il est un harnais autour d'agents qui
 * font ce travail eux-mêmes : les titres de fil et l'écriture de contrôle de
 * source. Afficher les six autres serait promettre des réglages qui ne
 * branchent rien — exactement le cosmétique que les gardes de ce dossier
 * refusent.
 */
import { useAtomValue } from "@effect/atom-react";
import { Link } from "@tanstack/react-router";
import {
  ProviderDriverKind,
  type ProviderInstanceId,
  type RuntimeMode,
  type ServerProviderModel,
} from "@t3tools/contracts";
import { DEFAULT_UNIFIED_SETTINGS } from "@t3tools/contracts/settings";
import { createModelSelection } from "@t3tools/shared/model";
import * as Equal from "effect/Equal";

import { EFFORT_REPORTE, libelleDuNiveau, niveauxDEffortDeclares } from "../../effortParDefaut";
import { usePrimarySettings, useUpdatePrimarySettings } from "../../hooks/useSettings";
import {
  getCustomModelOptionsByInstance,
  resolveAppModelSelectionState,
} from "../../modelSelection";
import {
  applyProviderInstanceSettings,
  deriveProviderInstanceEntries,
  sortProviderInstanceEntries,
} from "../../providerInstances";
import { primaryServerProvidersAtom } from "../../state/server";
import { ProviderModelPicker } from "../chat/ProviderModelPicker";
import { TraitsPicker } from "../chat/TraitsPicker";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import {
  SettingResetButton,
  SettingsPageContainer,
  SettingsRow,
  SettingsSection,
} from "./settingsLayout";
import { searchableSetting } from "./settingsSearch";

const DEFAULT_DRIVER_KIND = ProviderDriverKind.make("codex");

/** Le nom COURT de chaque mode, pour le bouton fermé. */
const RUNTIME_MODE_LABELS: Record<RuntimeMode, string> = {
  "approval-required": "Reads only",
  "auto-accept-edits": "Edits this project",
  auto: "Edits — self-approves",
  "full-access": "Full access",
};

/** Ce que dit le sélecteur d'effort quand le réglage vaut « ne touche à rien ». */
const EFFORT_REPORTE_LABEL = "Carry over";

export function AgentSettingsPanel() {
  const settings = usePrimarySettings();
  const updateSettings = useUpdatePrimarySettings();
  const serverProviders = useAtomValue(primaryServerProvidersAtom);

  const instanceEntries = sortProviderInstanceEntries(
    applyProviderInstanceSettings(deriveProviderInstanceEntries(serverProviders), settings),
  );

  // Les niveaux d'effort viennent des modèles INSTALLÉS, jamais d'une liste
  // écrite ici : voir effortParDefaut.ts pour pourquoi une énumération en dur
  // mentirait sur ce que le fournisseur accepte.
  const modelesInstalles: ReadonlyArray<ServerProviderModel> = instanceEntries.flatMap(
    (entry) => entry.models,
  );
  const niveauxDEffort = niveauxDEffortDeclares(modelesInstalles);
  const effortChoisi = settings.defaultReasoningEffort;
  const libelleEffort = libelleDuNiveau(niveauxDEffort, effortChoisi) ?? EFFORT_REPORTE_LABEL;

  const textGenerationModelSelection = resolveAppModelSelectionState(settings, serverProviders);
  const textGenInstanceId: ProviderInstanceId = textGenerationModelSelection.instanceId;
  const textGenModel = textGenerationModelSelection.model;
  const textGenModelOptions = textGenerationModelSelection.options;
  const textGenInstanceEntry = instanceEntries.find(
    (entry) => entry.instanceId === textGenInstanceId,
  );
  const textGenProvider = textGenInstanceEntry?.driverKind ?? DEFAULT_DRIVER_KIND;
  const textGenerationModelOptionsByInstance = getCustomModelOptionsByInstance(
    settings,
    serverProviders,
    textGenInstanceId,
    textGenModel,
  );
  const isTextGenerationModelDirty = !Equal.equals(
    settings.textGenerationModelSelection ?? null,
    DEFAULT_UNIFIED_SETTINGS.textGenerationModelSelection ?? null,
  );

  const usesDedicatedSourceControlWriter = settings.sourceControlWriterModelSelection !== null;

  return (
    <SettingsPageContainer>
      {/* L'EFFORT, en tête : c'est le réglage qu'on vient changer, et celui
          qui coûte le plus cher quand il est faux — trop bas, l'agent bâcle ;
          trop haut, chaque tour se paie en minutes et en quota. */}
      <SettingsSection title="Reasoning">
        <SettingsRow
          {...searchableSetting("default-reasoning-effort")}
          description="How hard a NEW thread thinks before you touch its model controls. Threads already open keep theirs, and the level only applies to models that offer it."
          status={
            niveauxDEffort.length === 0
              ? "No connected provider declares reasoning levels yet, so there is nothing to choose from."
              : undefined
          }
          resetAction={
            effortChoisi !== DEFAULT_UNIFIED_SETTINGS.defaultReasoningEffort ? (
              <SettingResetButton
                label="default reasoning effort"
                onClick={() =>
                  updateSettings({
                    defaultReasoningEffort: DEFAULT_UNIFIED_SETTINGS.defaultReasoningEffort,
                  })
                }
              />
            ) : null
          }
          control={
            <Select
              value={effortChoisi}
              onValueChange={(value) => updateSettings({ defaultReasoningEffort: String(value) })}
            >
              <SettingsSelectTrigger label="Default reasoning effort" value={libelleEffort} />
              <SelectPopup align="end" alignItemWithTrigger={false}>
                {/* « Carry over » est la valeur d'usine, et elle décrit le
                    comportement d'AUJOURD'HUI : l'effort suit le fil qu'on
                    regardait. Choisir un niveau, c'est décider d'un point de
                    départ fixe à la place. */}
                <SelectItem hideIndicator value={EFFORT_REPORTE}>
                  {EFFORT_REPORTE_LABEL} — keep the effort of the thread you were in
                </SelectItem>
                {niveauxDEffort.map((niveau) => (
                  <SelectItem key={niveau.id} hideIndicator value={niveau.id}>
                    {niveau.label}
                  </SelectItem>
                ))}
              </SelectPopup>
            </Select>
          }
        />
      </SettingsSection>

      {/* LE RÉGLAGE LE PLUS LOURD DE CONSÉQUENCES DE L'APPLICATION.

          Les libellés disent ce que l'agent PEUT FAIRE, en phrases — volé à
          Codex, dont les modes s'écrivent « Can edit files, but only in this
          workspace » plutôt que `workspace-write`. Chaque phrase est tirée du
          mapping réel (ClaudeAdapter.ts:3636, CodexSessionRuntime.ts:270), pas
          d'une intuition sur le nom du mode. */}
      <SettingsSection title="Execution">
        <SettingsRow
          {...searchableSetting("default-runtime-mode")}
          description="What a NEW thread is allowed to do before you touch anything. Threads already open keep their own mode."
          resetAction={
            settings.defaultRuntimeMode !== DEFAULT_UNIFIED_SETTINGS.defaultRuntimeMode ? (
              <SettingResetButton
                label="default execution mode"
                onClick={() =>
                  updateSettings({
                    defaultRuntimeMode: DEFAULT_UNIFIED_SETTINGS.defaultRuntimeMode,
                  })
                }
              />
            ) : null
          }
          control={
            <Select
              value={settings.defaultRuntimeMode}
              onValueChange={(value) =>
                updateSettings({ defaultRuntimeMode: value as RuntimeMode })
              }
            >
              {/* Le déclencheur reste COURT, le menu explique. Une phrase
                  entière dans un bouton fermé serait illisible ; c'est au
                  moment du CHOIX qu'on a besoin de la conséquence. */}
              <SettingsSelectTrigger
                label="Default execution mode"
                value={RUNTIME_MODE_LABELS[settings.defaultRuntimeMode]}
              />
              <SelectPopup align="end" alignItemWithTrigger={false}>
                <SelectItem hideIndicator value="approval-required">
                  Reads only — asks before any change
                </SelectItem>
                <SelectItem hideIndicator value="auto-accept-edits">
                  Edits this project — asks for anything else
                </SelectItem>
                <SelectItem hideIndicator value="auto">
                  Edits this project — approves its own requests
                </SelectItem>
                <SelectItem hideIndicator value="full-access">
                  Full access — edits anything, runs anything
                </SelectItem>
              </SelectPopup>
            </Select>
          }
        />
      </SettingsSection>

      {/* LES RÔLES, tous ceux qui existent et RIEN de plus.
          Deux seulement, et c'est la vérité du produit : le reste du travail
          auxiliaire (vision, compaction, recherche, MCP) se fait à l'intérieur
          des agents des fournisseurs, pas ici. */}
      <SettingsSection title="Models by role">
        <SettingsRow
          {...searchableSetting("text-generation-model")}
          description="Model used for the short text Raptor writes itself — thread titles, and source control content unless the role below overrides it."
          resetAction={
            isTextGenerationModelDirty ? (
              <SettingResetButton
                label="text generation model"
                onClick={() =>
                  updateSettings({
                    textGenerationModelSelection:
                      DEFAULT_UNIFIED_SETTINGS.textGenerationModelSelection,
                  })
                }
              />
            ) : null
          }
          control={
            <div className="flex flex-wrap items-center justify-end gap-1.5">
              <ProviderModelPicker
                activeInstanceId={textGenInstanceId}
                model={textGenModel}
                lockedProvider={null}
                instanceEntries={instanceEntries}
                modelOptionsByInstance={textGenerationModelOptionsByInstance}
                triggerVariant="outline"
                triggerClassName="min-w-0 max-w-none shrink-0 text-foreground/90 hover:text-foreground"
                onInstanceModelChange={(instanceId, model) => {
                  updateSettings({
                    textGenerationModelSelection: resolveAppModelSelectionState(
                      {
                        ...settings,
                        textGenerationModelSelection: createModelSelection(instanceId, model),
                      },
                      serverProviders,
                    ),
                  });
                }}
              />
              <TraitsPicker
                provider={textGenProvider}
                models={
                  // Use the exact instance's models (rather than the
                  // first-kind-match) so a custom text-gen instance like
                  // `codex_personal` gets its own model list, not the
                  // default Codex one.
                  textGenInstanceEntry?.models ?? []
                }
                model={textGenModel}
                prompt=""
                onPromptChange={() => {}}
                modelOptions={textGenModelOptions}
                allowPromptInjectedEffort={false}
                triggerVariant="outline"
                triggerClassName="min-w-0 max-w-none shrink-0 text-foreground/90 hover:text-foreground"
                onModelOptionsChange={(nextOptions) => {
                  updateSettings({
                    textGenerationModelSelection: resolveAppModelSelectionState(
                      {
                        ...settings,
                        textGenerationModelSelection: createModelSelection(
                          textGenInstanceId,
                          textGenModel,
                          nextOptions,
                        ),
                      },
                      serverProviders,
                    ),
                  });
                }}
              />
            </div>
          }
        />

        {/* UN RENVOI, PAS UN DEUXIÈME ENDROIT OÙ RÉGLER LA MÊME CHOSE.
            Le modèle rédacteur de contrôle de source ne se règle pas seul : il
            sert un style d'écriture (conventions du dépôt, Conventional
            Commits, consignes libres) qui vit juste à côté de lui dans Source
            Control. Le déplacer ici couperait une décision en deux pages. Ce
            qui manquait, c'est de savoir qu'il EXISTE — le rôle se nomme donc
            ici, et le lien tombe sur la ligne exacte. */}
        <SettingsRow
          title="Source control writer"
          description={
            usesDedicatedSourceControlWriter
              ? "Change descriptions, change request titles, and branch names run on their own model, set next to the writing style they follow."
              : "Change descriptions, change request titles, and branch names run on the text generation model above. Source control can give them a dedicated one."
          }
          control={
            <Link
              to="/settings/source-control"
              hash="source-control-writer-model"
              replace
              hashScrollIntoView={false}
              className="text-sm font-medium text-foreground/90 underline-offset-4 hover:text-foreground hover:underline"
            >
              Open in Source Control
            </Link>
          }
        />
      </SettingsSection>
    </SettingsPageContainer>
  );
}

/**
 * Le déclencheur d'une liste de cette page — même largeur pour toutes.
 *
 * Deux listes empilées dont les boutons n'ont pas la même largeur donnent une
 * colonne de droite en dents de scie. Une seule déclaration, donc une seule
 * largeur, et le prochain réglage l'hérite sans y penser.
 */
function SettingsSelectTrigger({ label, value }: { label: string; value: string }) {
  return (
    <SelectTrigger className="w-full sm:w-52" aria-label={label}>
      <SelectValue>{value}</SelectValue>
    </SelectTrigger>
  );
}
