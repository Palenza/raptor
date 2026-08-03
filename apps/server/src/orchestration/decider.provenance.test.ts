import {
  CommandId,
  MessageId,
  ProjectId,
  ProviderInstanceId,
  ThreadId,
  TurnId,
  type OrchestrationReadModel,
  type OrchestrationSession,
} from "@t3tools/contracts";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";

import { decideOrchestrationCommand } from "./decider.ts";

const NOW = "2026-01-01T00:00:00.000Z";
const THREAD_ID = ThreadId.make("thread-1");
const TURN_ID = TurnId.make("turn-1");

function makeReadModel(input: {
  readonly model: string;
  readonly selectedInstanceId: string;
  readonly sessionInstanceId?: string;
}): OrchestrationReadModel {
  const session: OrchestrationSession | null = input.sessionInstanceId
    ? {
        threadId: THREAD_ID,
        status: "running",
        providerName: "Claude",
        providerInstanceId: ProviderInstanceId.make(input.sessionInstanceId),
        runtimeMode: "full-access",
        activeTurnId: TURN_ID,
        lastError: null,
        updatedAt: NOW,
      }
    : null;

  return {
    snapshotSequence: 0,
    projects: [],
    threads: [
      {
        id: THREAD_ID,
        projectId: ProjectId.make("project-1"),
        title: "Thread",
        modelSelection: {
          instanceId: ProviderInstanceId.make(input.selectedInstanceId),
          model: input.model,
        },
        runtimeMode: "full-access",
        interactionMode: "default",
        branch: null,
        worktreePath: null,
        latestTurn: null,
        createdAt: NOW,
        updatedAt: NOW,
        archivedAt: null,
        settledOverride: null,
        settledAt: null,
        deletedAt: null,
        messages: [],
        proposedPlans: [],
        activities: [],
        checkpoints: [],
        session,
      },
    ],
    updatedAt: NOW,
  };
}

function completeAssistantMessage(readModel: OrchestrationReadModel) {
  return decideOrchestrationCommand({
    command: {
      type: "thread.message.assistant.complete",
      commandId: CommandId.make("cmd-assistant-complete"),
      threadId: THREAD_ID,
      messageId: MessageId.make("message-1"),
      turnId: TURN_ID,
      createdAt: NOW,
    },
    readModel,
  });
}

it.layer(NodeServices.layer)("answer provenance decider", (it) => {
  it.effect("stamps the completed answer with its model and account", () =>
    Effect.gen(function* () {
      const decided = yield* completeAssistantMessage(
        makeReadModel({
          model: "claude-opus-5",
          selectedInstanceId: "claudeAgent",
          sessionInstanceId: "claudeAgent_work",
        }),
      );
      const events = Array.isArray(decided) ? decided : [decided];
      expect(events).toHaveLength(1);
      const event = events[0];
      expect(event?.type).toBe("thread.message-sent");
      if (event?.type === "thread.message-sent") {
        expect(event.payload.model).toBe("claude-opus-5");
        // The session's account wins: a rate-limit rotation retargets the
        // session, and that is the account that actually answered.
        expect(event.payload.providerInstanceId).toBe(ProviderInstanceId.make("claudeAgent_work"));
      }
    }),
  );

  it.effect("falls back to the thread selection when no session record remains", () =>
    Effect.gen(function* () {
      const decided = yield* completeAssistantMessage(
        makeReadModel({ model: "gpt-5.4", selectedInstanceId: "codex_personal" }),
      );
      const events = Array.isArray(decided) ? decided : [decided];
      const event = events[0];
      if (event?.type === "thread.message-sent") {
        expect(event.payload.model).toBe("gpt-5.4");
        expect(event.payload.providerInstanceId).toBe(ProviderInstanceId.make("codex_personal"));
      }
    }),
  );

  it.effect("records no model rather than an empty one", () =>
    Effect.gen(function* () {
      const decided = yield* completeAssistantMessage(
        makeReadModel({ model: "   ", selectedInstanceId: "codex" }),
      );
      const events = Array.isArray(decided) ? decided : [decided];
      const event = events[0];
      if (event?.type === "thread.message-sent") {
        expect(event.payload.model).toBeUndefined();
        expect(event.payload.providerInstanceId).toBe(ProviderInstanceId.make("codex"));
      }
    }),
  );
});
