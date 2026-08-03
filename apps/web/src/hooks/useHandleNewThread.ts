import { useAtomValue } from "@effect/atom-react";
import {
  scopedProjectKey,
  scopeProjectRef,
  scopeThreadRef,
} from "@t3tools/client-runtime/environment";
import { type ClientSettings, type RuntimeMode, type ScopedProjectRef } from "@t3tools/contracts";
import { getProviderOptionDescriptors } from "@t3tools/shared/model";
import { useParams, useRouter } from "@tanstack/react-router";
import { useCallback, useMemo } from "react";
import {
  markPromotedDraftThreadByRef,
  type DraftId,
  type DraftThreadEnvMode,
  type DraftThreadState,
  useComposerDraftStore,
} from "../composerDraftStore";
import { newDraftId, newThreadId } from "../lib/utils";
import { orderItemsByPreferredIds } from "../components/Sidebar.logic";
import {
  deriveLogicalProjectKeyFromSettings,
  getProjectOrderKey,
  selectProjectGroupingSettings,
} from "../logicalProject";
import { readThreadShell, useProjects, useThread } from "../state/entities";
import { resolveNewDraftStartFromOrigin } from "../lib/chatThreadActions";
import { primaryServerProvidersAtom, primaryServerSettingsAtom } from "../state/server";
import {
  deriveProviderInstanceEntries,
  resolveDefaultProviderModelSelection,
} from "../providerInstances";
import { getProviderModelCapabilities } from "../providerModels";
import { selectionAvecEffortParDefaut } from "../effortParDefaut";
import { resolveThreadRouteTarget } from "../threadRoutes";
import { legacyProjectCwdPreferenceKey, useUiStateStore } from "../uiStateStore";
import { useClientSettings } from "./useSettings";

/**
 * Sélecteur au niveau MODULE, jamais en ligne : `useClientSettings` le garde
 * en dépendance d'un `useMemo`. Une flèche recréée à chaque rendu invaliderait
 * le mémo à chaque fois — le réglage marcherait toujours, mais en re-calculant
 * pour rien à chaque frappe.
 */
const selectDefaultRuntimeMode = (settings: ClientSettings): RuntimeMode =>
  settings.defaultRuntimeMode;

/** Même raison que ci-dessus : un sélecteur stable, jamais une flèche en ligne. */
const selectDefaultReasoningEffort = (settings: ClientSettings): string =>
  settings.defaultReasoningEffort;

/**
 * LE MODE D'UN FIL NEUF — une décision minuscule, isolée pour être éprouvée.
 *
 * Elle tient en une ligne, et c'est précisément pour ça qu'elle méritait de
 * sortir du hook : à l'intérieur, elle n'était protégée par rien. Un `??`
 * remplacé par une constante en dur serait passé sans un seul rouge, et le
 * réglage serait redevenu décoratif — la panne exacte que ce chantier combat.
 *
 * La règle : le mode REPORTÉ d'un fil qu'on prolonge passe devant le réglage.
 * Continuer un travail en gardant ses droits est plus attendu que le voir
 * retomber sur un défaut global.
 */
export function modeDunNouveauFil(input: {
  readonly reporte: RuntimeMode | null | undefined;
  readonly defaut: RuntimeMode;
}): RuntimeMode {
  return input.reporte ?? input.defaut;
}

export function useNewThreadHandler() {
  const projects = useProjects();
  // New-thread defaults are a user preference, and the settings UI only ever
  // edits the primary environment's settings.json. Reading the target
  // environment's own settings here would silently reset remote projects to
  // the decoded defaults ("local" mode, current branch), since nothing can
  // set those values on a remote server.
  const primaryServerSettings = useAtomValue(primaryServerSettingsAtom);
  const projectGroupingSettings = useClientSettings(selectProjectGroupingSettings);
  // Le mode d'exécution des fils NEUFS. Il ne touche pas les fils déjà
  // ouverts, qui gardent le leur — un réglage qui reconfigurerait à distance
  // une session en cours serait une surprise, pas une préférence.
  const defaultRuntimeMode = useClientSettings(selectDefaultRuntimeMode);
  // L'effort de raisonnement des fils NEUFS. Même portée que le mode
  // d'exécution — et même refus de toucher aux fils ouverts. Il lui faut en
  // plus le catalogue des fournisseurs : on n'envoie un niveau à un modèle
  // que s'il l'a lui-même déclaré (cf. effortParDefaut.ts).
  const defaultReasoningEffort = useClientSettings(selectDefaultReasoningEffort);
  const serverProviders = useAtomValue(primaryServerProvidersAtom);
  const router = useRouter();
  const getCurrentRouteTarget = useCallback(() => {
    const currentRouteParams = router.state.matches[router.state.matches.length - 1]?.params ?? {};
    return resolveThreadRouteTarget(currentRouteParams);
  }, [router]);

  return useCallback(
    (
      projectRef: ScopedProjectRef,
      options?: {
        branch?: string | null;
        worktreePath?: string | null;
        envMode?: DraftThreadEnvMode;
        startFromOrigin?: boolean;
        replace?: boolean;
      },
    ): Promise<void> => {
      const {
        getComposerDraft,
        getDraftSessionByLogicalProjectKey,
        getDraftSession,
        getDraftThread,
        applyStickyState,
        setDraftThreadContext,
        setLogicalProjectDraftThreadId,
        setModelSelection,
      } = useComposerDraftStore.getState();
      const currentRouteTarget = getCurrentRouteTarget();
      // A new thread carries the user's *working mode* from the thread being
      // viewed: model (including options like reasoning effort and context
      // window), permission mode, and interaction mode. Branch, worktree, and
      // env mode never carry implicitly — those come from the configured
      // defaults unless the caller passes them explicitly.
      const carrySourceShell =
        currentRouteTarget?.kind === "server"
          ? readThreadShell(currentRouteTarget.threadRef)
          : null;
      const carrySourceDraft =
        currentRouteTarget?.kind === "draft" ? getDraftSession(currentRouteTarget.draftId) : null;
      // Composer overrides win over the persisted thread state — they are
      // what the user currently sees in the composer controls.
      const carrySourceComposer = currentRouteTarget
        ? getComposerDraft(
            currentRouteTarget.kind === "server"
              ? currentRouteTarget.threadRef
              : currentRouteTarget.draftId,
          )
        : null;
      const composerActiveProvider = carrySourceComposer?.activeProvider ?? null;
      const composerModelSelection = composerActiveProvider
        ? (carrySourceComposer?.modelSelectionByProvider[composerActiveProvider] ?? null)
        : null;
      const carryModelSelection =
        composerModelSelection ?? carrySourceShell?.modelSelection ?? null;
      /**
       * L'effort de raisonnement du fil qu'on vient d'ouvrir, ramené au
       * niveau choisi dans Réglages → Agent.
       *
       * Se lance APRÈS le report : le report écrit d'abord la sélection
       * complète du fil regardé (modèle, fenêtre de contexte, palier), puis
       * ce passage n'en corrige QUE l'effort. Le modèle continue de suivre le
       * travail en cours ; seule la profondeur de réflexion revient au point
       * de départ décidé une fois pour toutes.
       *
       * Ne fait rien si le réglage vaut « ne touche à rien », si le modèle
       * n'offre pas ce niveau, ou s'il y est déjà — les trois refus vivent
       * dans `selectionAvecEffortParDefaut`, avec leurs tests.
       */
      const ramenerAEffortParDefaut = (cible: DraftId): void => {
        const brouillon = getComposerDraft(cible);
        const instanceId = brouillon?.activeProvider ?? null;
        const selectionDuBrouillon = instanceId
          ? (brouillon?.modelSelectionByProvider[instanceId] ?? null)
          : null;
        // LE PREMIER FIL D'UNE INSTALLATION NEUVE n'a rien à reporter et aucun
        // état « sticky » : son brouillon ne porte donc AUCUNE sélection, et
        // sans ce repli le réglage resterait sans effet jusqu'au deuxième fil
        // — inerte exactement là où on vient de le choisir. On résout alors la
        // même sélection que le composeur afficherait de toute façon
        // (`resolveDefaultProviderModelSelection`, dont la vocation est
        // justement « a project or new thread »), et on n'écrit que si le
        // niveau demandé s'y applique vraiment.
        const selection =
          selectionDuBrouillon === null
            ? resolveDefaultProviderModelSelection(serverProviders, null)
            : selectionDuBrouillon;
        if (!selection) return;
        const entree = deriveProviderInstanceEntries(serverProviders).find(
          (candidate) => candidate.instanceId === selection.instanceId,
        );
        if (!entree) return;
        const suivante = selectionAvecEffortParDefaut({
          selection,
          descripteurs: getProviderOptionDescriptors({
            caps: getProviderModelCapabilities(entree.models, selection.model, entree.driverKind),
            selections: selection.options,
          }),
          defaut: defaultReasoningEffort,
        });
        if (suivante) setModelSelection(cible, suivante, { replaceOptions: true });
      };
      const carryRuntimeMode =
        carrySourceComposer?.runtimeMode ??
        carrySourceShell?.runtimeMode ??
        carrySourceDraft?.runtimeMode ??
        null;
      const carryInteractionMode =
        carrySourceComposer?.interactionMode ??
        carrySourceShell?.interactionMode ??
        carrySourceDraft?.interactionMode ??
        null;
      const project = projects.find(
        (candidate) =>
          candidate.id === projectRef.projectId &&
          candidate.environmentId === projectRef.environmentId,
      );
      const logicalProjectKey = project
        ? deriveLogicalProjectKeyFromSettings(project, projectGroupingSettings)
        : scopedProjectKey(projectRef);
      const hasBranchOption = options?.branch !== undefined;
      const hasWorktreePathOption = options?.worktreePath !== undefined;
      const hasEnvModeOption = options?.envMode !== undefined;
      const hasStartFromOriginOption = options?.startFromOrigin !== undefined;
      const storedDraftThread = getDraftSessionByLogicalProjectKey(logicalProjectKey);
      const storedDraftThreadRef = storedDraftThread
        ? scopeThreadRef(storedDraftThread.environmentId, storedDraftThread.threadId)
        : null;
      const reusableStoredDraftThread =
        storedDraftThreadRef && readThreadShell(storedDraftThreadRef) !== null
          ? null
          : storedDraftThread;
      if (storedDraftThreadRef && reusableStoredDraftThread === null) {
        markPromotedDraftThreadByRef(storedDraftThreadRef);
      }
      const latestActiveDraftThread: DraftThreadState | null = currentRouteTarget
        ? currentRouteTarget.kind === "server"
          ? getDraftThread(currentRouteTarget.threadRef)
          : getDraftSession(currentRouteTarget.draftId)
        : null;
      if (reusableStoredDraftThread) {
        return (async () => {
          const isDraftAlreadyOpen =
            currentRouteTarget?.kind === "draft" &&
            currentRouteTarget.draftId === reusableStoredDraftThread.draftId;
          const hasExplicitWorkspaceOption =
            hasBranchOption ||
            hasWorktreePathOption ||
            hasEnvModeOption ||
            hasStartFromOriginOption;
          // Resurrecting a stored draft must not resurrect its stale context:
          // explicit workspace options win outright; otherwise the env context
          // resets to the configured defaults so drafts seeded before a
          // defaults change (or by the old carry-over behavior) stop landing
          // on "current checkout" branches forever. Composer text is
          // preserved. When the draft is already open and no options were
          // passed, leave it alone entirely — the user may have just picked a
          // branch in the composer.
          const defaultEnvMode = primaryServerSettings.defaultThreadEnvMode;
          const workspaceContext = hasExplicitWorkspaceOption
            ? {
                ...(hasBranchOption ? { branch: options?.branch ?? null } : {}),
                ...(hasWorktreePathOption ? { worktreePath: options?.worktreePath ?? null } : {}),
                ...(hasEnvModeOption ? { envMode: options?.envMode } : {}),
                ...(hasStartFromOriginOption ? { startFromOrigin: options?.startFromOrigin } : {}),
              }
            : isDraftAlreadyOpen
              ? null
              : {
                  branch: null,
                  worktreePath: null,
                  envMode: defaultEnvMode,
                  startFromOrigin: resolveNewDraftStartFromOrigin({
                    envMode: defaultEnvMode,
                    newWorktreesStartFromOrigin: primaryServerSettings.newWorktreesStartFromOrigin,
                  }),
                };
          if (workspaceContext) {
            setDraftThreadContext(reusableStoredDraftThread.draftId, {
              ...workspaceContext,
              ...(carryRuntimeMode ? { runtimeMode: carryRuntimeMode } : {}),
              ...(carryInteractionMode ? { interactionMode: carryInteractionMode } : {}),
            });
            if (carryModelSelection) {
              // The carried selection is a complete snapshot of the viewed
              // thread's model state: absent options mean "no options", not
              // "keep the stale draft's options".
              setModelSelection(reusableStoredDraftThread.draftId, carryModelSelection, {
                replaceOptions: true,
              });
            }
            // Le brouillon ressuscité est, pour l'utilisateur, un fil NEUF :
            // il repart donc lui aussi à l'effort par défaut. Hors de ce
            // bloc, en revanche, on ne touche à rien — le brouillon est déjà
            // ouvert et son effort vient peut-être d'être changé au composeur.
            ramenerAEffortParDefaut(reusableStoredDraftThread.draftId);
          }
          // The workspace context must also ride along here: when projectRef
          // targets a different physical member of the logical project,
          // createDraftThreadState treats the remap as a project change and
          // would otherwise wipe branch/worktree, undoing the write above.
          setLogicalProjectDraftThreadId(
            logicalProjectKey,
            projectRef,
            reusableStoredDraftThread.draftId,
            {
              threadId: reusableStoredDraftThread.threadId,
              ...workspaceContext,
              ...(carryRuntimeMode ? { runtimeMode: carryRuntimeMode } : {}),
              ...(carryInteractionMode ? { interactionMode: carryInteractionMode } : {}),
            },
          );
          if (
            currentRouteTarget?.kind === "draft" &&
            currentRouteTarget.draftId === reusableStoredDraftThread.draftId
          ) {
            return;
          }
          await router.navigate({
            to: "/draft/$draftId",
            params: { draftId: reusableStoredDraftThread.draftId },
            replace: options?.replace ?? false,
          });
        })();
      }

      if (
        latestActiveDraftThread &&
        currentRouteTarget?.kind === "draft" &&
        latestActiveDraftThread.logicalProjectKey === logicalProjectKey &&
        latestActiveDraftThread.promotedTo == null
      ) {
        if (
          hasBranchOption ||
          hasWorktreePathOption ||
          hasEnvModeOption ||
          hasStartFromOriginOption
        ) {
          setDraftThreadContext(currentRouteTarget.draftId, {
            ...(hasBranchOption ? { branch: options?.branch ?? null } : {}),
            ...(hasWorktreePathOption ? { worktreePath: options?.worktreePath ?? null } : {}),
            ...(hasEnvModeOption ? { envMode: options?.envMode } : {}),
            ...(hasStartFromOriginOption ? { startFromOrigin: options?.startFromOrigin } : {}),
          });
        }
        setLogicalProjectDraftThreadId(logicalProjectKey, projectRef, currentRouteTarget.draftId, {
          threadId: latestActiveDraftThread.threadId,
          createdAt: latestActiveDraftThread.createdAt,
          runtimeMode: latestActiveDraftThread.runtimeMode,
          interactionMode: latestActiveDraftThread.interactionMode,
          ...(hasBranchOption ? { branch: options?.branch ?? null } : {}),
          ...(hasWorktreePathOption ? { worktreePath: options?.worktreePath ?? null } : {}),
          ...(hasEnvModeOption ? { envMode: options?.envMode } : {}),
          ...(hasStartFromOriginOption ? { startFromOrigin: options?.startFromOrigin } : {}),
        });
        return Promise.resolve();
      }

      const draftId = newDraftId();
      const threadId = newThreadId();
      const createdAt = new Date().toISOString();
      const initialEnvMode = options?.envMode ?? primaryServerSettings.defaultThreadEnvMode;
      return (async () => {
        setLogicalProjectDraftThreadId(logicalProjectKey, projectRef, draftId, {
          threadId,
          createdAt,
          branch: options?.branch ?? null,
          worktreePath: options?.worktreePath ?? null,
          envMode: initialEnvMode,
          startFromOrigin:
            options?.startFromOrigin ??
            resolveNewDraftStartFromOrigin({
              envMode: initialEnvMode,
              newWorktreesStartFromOrigin: primaryServerSettings.newWorktreesStartFromOrigin,
            }),
          runtimeMode: modeDunNouveauFil({
            reporte: carryRuntimeMode,
            defaut: defaultRuntimeMode,
          }),
          ...(carryInteractionMode ? { interactionMode: carryInteractionMode } : {}),
        });
        applyStickyState(draftId);
        if (carryModelSelection) {
          // After sticky state so the viewed thread's exact selection
          // (model + options like effort and context window) wins over the
          // globally sticky one. replaceOptions: the carried selection is a
          // complete snapshot — absent options mean "no options", not "keep
          // whatever sticky state just wrote".
          setModelSelection(draftId, carryModelSelection, { replaceOptions: true });
        }
        ramenerAEffortParDefaut(draftId);

        await router.navigate({
          to: "/draft/$draftId",
          params: { draftId },
          replace: options?.replace ?? false,
        });
      })();
    },
    // `defaultRuntimeMode` et `defaultReasoningEffort` FONT PARTIE des
    // dépendances, et ce n'est pas une précaution de style : le dépôt
    // désactive `react-hooks/exhaustive-deps` (vite.config.ts). Un réglage
    // oublié ici reste figé sur sa valeur d'ouverture — on choisit « Max »,
    // les fils neufs continuent de partir sur l'ancienne valeur jusqu'au
    // prochain changement de projet, sans un seul rouge. `defaultRuntimeMode`
    // manquait depuis son ajout ; `effortParDefaut.test.ts` garde les deux.
    [
      defaultReasoningEffort,
      defaultRuntimeMode,
      getCurrentRouteTarget,
      primaryServerSettings,
      projectGroupingSettings,
      projects,
      router,
      serverProviders,
    ],
  );
}

export function useHandleNewThread() {
  const projectOrder = useUiStateStore((store) => store.projectOrder);
  const routeTarget = useParams({
    strict: false,
    select: (params) => resolveThreadRouteTarget(params),
  });
  const routeThreadRef = routeTarget?.kind === "server" ? routeTarget.threadRef : null;
  const activeThread = useThread(routeThreadRef);
  const getDraftThread = useComposerDraftStore((store) => store.getDraftThread);
  const activeDraftThread = useComposerDraftStore(() =>
    routeTarget
      ? routeTarget.kind === "server"
        ? getDraftThread(routeTarget.threadRef)
        : useComposerDraftStore.getState().getDraftSession(routeTarget.draftId)
      : null,
  );
  const projects = useProjects();
  const orderedProjects = useMemo(() => {
    return orderItemsByPreferredIds({
      items: projects,
      preferredIds: projectOrder,
      getId: getProjectOrderKey,
      getPreferenceIds: (project) => [
        getProjectOrderKey(project),
        legacyProjectCwdPreferenceKey(project.workspaceRoot),
      ],
    });
  }, [projectOrder, projects]);
  const handleNewThread = useNewThreadHandler();

  return {
    activeDraftThread,
    activeThread,
    defaultProjectRef: orderedProjects[0]
      ? scopeProjectRef(orderedProjects[0].environmentId, orderedProjects[0].id)
      : null,
    handleNewThread,
    routeThreadRef,
  };
}
