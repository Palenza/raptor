import type { OrchestrationThreadActivity } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import { deriveAgentRoster, deriveRosterPattern } from "./agentRoster.logic";

let sequence = 0;

/** Une activité telle que l'ingestion la persiste — mêmes clés, même forme. */
const activity = (
  kind: string,
  payload: Record<string, unknown>,
  summary = "Task started",
  createdAt = `2026-01-01T00:00:${String(sequence % 60).padStart(2, "0")}Z`,
): OrchestrationThreadActivity =>
  ({
    id: `evt-${(sequence += 1)}`,
    tone: "info",
    kind,
    summary,
    payload,
    turnId: null,
    createdAt,
  }) as unknown as OrchestrationThreadActivity;

describe("deriveAgentRoster", () => {
  it("names a just-launched agent and gives it NO numbers", () => {
    const roster = deriveAgentRoster([
      activity("task.started", { taskId: "t1", detail: "Explore the pricing pipeline" }),
    ]);

    expect(roster).toHaveLength(1);
    expect(roster[0]?.name).toBe("Explore the pricing pipeline");
    expect(roster[0]?.lifecycle).toBe("declared");
    expect(roster[0]?.tokens).toBeUndefined();
    expect(roster[0]?.activity).toBeUndefined();
    expect(roster[0]?.lastTool).toBeUndefined();
  });

  it("turns an agent active on its first progress, with its measured numbers", () => {
    const roster = deriveAgentRoster([
      activity("task.started", { taskId: "t1", detail: "Explore the pricing pipeline" }),
      activity(
        "task.progress",
        {
          taskId: "t1",
          title: "Explore the pricing pipeline",
          summary: "Reading tariff tables",
          lastToolName: "Read",
          usage: { input_tokens: 100_000, output_tokens: 2_400 },
        },
        "Explore the pricing pipeline",
      ),
    ]);

    expect(roster[0]?.lifecycle).toBe("active");
    expect(roster[0]?.name).toBe("Explore the pricing pipeline");
    expect(roster[0]?.activity).toBe("Reading tariff tables");
    expect(roster[0]?.lastTool).toBe("Read");
    expect(roster[0]?.tokens).toBe(102_400);
  });

  it("settles an agent on completion and keeps the last numbers it reported", () => {
    const roster = deriveAgentRoster([
      activity("task.started", { taskId: "t1", detail: "Audit the guards" }),
      activity(
        "task.progress",
        { taskId: "t1", title: "Audit the guards", usage: { input_tokens: 50 } },
        "Audit the guards",
      ),
      activity(
        "task.completed",
        { taskId: "t1", status: "completed", title: "Audit the guards" },
        "Task completed",
      ),
    ]);

    expect(roster[0]?.lifecycle).toBe("settled");
    expect(roster[0]?.outcome).toBe("completed");
    expect(roster[0]?.tokens).toBe(50);
  });

  it("reports a failed outcome as such", () => {
    const roster = deriveAgentRoster([
      activity("task.started", { taskId: "t1", detail: "Run the suite" }),
      activity("task.completed", { taskId: "t1", status: "failed" }, "Task failed"),
    ]);

    expect(roster[0]?.lifecycle).toBe("settled");
    expect(roster[0]?.outcome).toBe("failed");
  });

  it("holds each agent at its launch position when another finishes first", () => {
    const roster = deriveAgentRoster([
      activity("task.started", { taskId: "t1", detail: "First" }),
      activity("task.started", { taskId: "t2", detail: "Second" }),
      activity("task.started", { taskId: "t3", detail: "Third" }),
      activity("task.completed", { taskId: "t2", status: "completed" }, "Task completed"),
      activity("task.progress", { taskId: "t3", title: "Third" }, "Third"),
    ]);

    expect(roster.map((agent) => agent.name)).toEqual(["First", "Second", "Third"]);
    expect(roster.map((agent) => agent.lifecycle)).toEqual(["declared", "settled", "active"]);
  });

  it("keeps the first event's timestamp as the agent's clock base", () => {
    const roster = deriveAgentRoster([
      activity(
        "task.started",
        { taskId: "t1", detail: "Slow one" },
        "Task started",
        "2026-01-01T10:00:00Z",
      ),
      activity(
        "task.progress",
        { taskId: "t1", title: "Slow one" },
        "Slow one",
        "2026-01-01T10:07:00Z",
      ),
    ]);

    expect(roster[0]?.startedAt).toBe("2026-01-01T10:00:00Z");
  });

  it("falls back to the server summary only until a real name arrives", () => {
    const started = deriveAgentRoster([
      activity("task.started", { taskId: "t1" }, "plan task started"),
    ]);
    expect(started[0]?.name).toBe("plan task started");

    const named = deriveAgentRoster([
      activity("task.started", { taskId: "t1" }, "plan task started"),
      activity(
        "task.progress",
        { taskId: "t1", title: "Plan the migration" },
        "Plan the migration",
      ),
    ]);
    expect(named[0]?.name).toBe("Plan the migration");
  });

  it("shows no token count when the provider measured nothing", () => {
    const roster = deriveAgentRoster([
      activity("task.started", { taskId: "t1", detail: "Quiet one" }),
      activity(
        "task.progress",
        { taskId: "t1", title: "Quiet one", usage: { input_tokens: 0, output_tokens: 0 } },
        "Quiet one",
      ),
    ]);

    expect(roster[0]?.tokens).toBeUndefined();
  });

  it("never invents an agent from an activity that carries no taskId", () => {
    const roster = deriveAgentRoster([
      activity("task.progress", { title: "Nameless" }, "Nameless"),
      activity("tool.completed", { taskId: "t1" }, "Ran a tool"),
    ]);

    expect(roster).toEqual([]);
  });

  it("keeps the last reported numbers when a later event carries none", () => {
    const roster = deriveAgentRoster([
      activity(
        "task.progress",
        { taskId: "t1", title: "Worker", usage: { input_tokens: 900 }, lastToolName: "Grep" },
        "Worker",
      ),
      activity("task.completed", { taskId: "t1", status: "completed" }, "Task completed"),
    ]);

    expect(roster[0]?.tokens).toBe(900);
    expect(roster[0]?.lastTool).toBe("Grep");
  });
});

describe("deriveRosterPattern", () => {
  it("keeps one mark per agent, in launch order, and counts each state", () => {
    const pattern = deriveRosterPattern(
      deriveAgentRoster([
        activity("task.started", { taskId: "t1", detail: "One" }),
        activity("task.started", { taskId: "t2", detail: "Two" }),
        activity("task.started", { taskId: "t3", detail: "Three" }),
        activity("task.progress", { taskId: "t1", title: "One" }, "One"),
        activity("task.completed", { taskId: "t2", status: "completed" }, "Task completed"),
      ]),
    );

    expect(pattern.marks).toEqual([
      { taskId: "t1", lifecycle: "active" },
      { taskId: "t2", lifecycle: "settled" },
      { taskId: "t3", lifecycle: "declared" },
    ]);
    expect(pattern.active).toBe(1);
    expect(pattern.settled).toBe(1);
    expect(pattern.declared).toBe(1);
    expect(pattern.total).toBe(3);
  });

  it("counts only what is known — never a predicted final total", () => {
    expect(deriveRosterPattern([]).total).toBe(0);
  });
});
