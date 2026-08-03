import { EnvironmentId, type ResolvedKeybindingsConfig, ThreadId } from "@t3tools/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vite-plus/test";

import { ChatHeader, shouldShowOpenInPicker } from "./ChatHeader";

describe("shouldShowOpenInPicker", () => {
  const primaryEnvironmentId = EnvironmentId.make("environment-primary");

  it("shows the picker for projects in the primary environment", () => {
    expect(
      shouldShowOpenInPicker({
        activeProjectName: "codething-mvp",
        activeThreadEnvironmentId: primaryEnvironmentId,
        primaryEnvironmentId,
      }),
    ).toBe(true);
  });

  it("hides the picker when hosted static mode has no primary environment", () => {
    expect(
      shouldShowOpenInPicker({
        activeProjectName: "codething-mvp",
        activeThreadEnvironmentId: EnvironmentId.make("environment-remote"),
        primaryEnvironmentId: null,
      }),
    ).toBe(false);
  });

  it("hides the picker for remote environments", () => {
    expect(
      shouldShowOpenInPicker({
        activeProjectName: "codething-mvp",
        activeThreadEnvironmentId: EnvironmentId.make("environment-remote"),
        primaryEnvironmentId,
      }),
    ).toBe(false);
  });

  it("hides the picker when there is no active project", () => {
    expect(
      shouldShowOpenInPicker({
        activeProjectName: undefined,
        activeThreadEnvironmentId: primaryEnvironmentId,
        primaryEnvironmentId,
      }),
    ).toBe(false);
  });
});

describe("compteur de diff cumulé du fil", () => {
  const EMPTY_KEYBINDINGS: ResolvedKeybindingsConfig = [];

  function renderHeader(threadDiffAdditions: number, threadDiffDeletions: number) {
    return renderToStaticMarkup(
      <ChatHeader
        activeThreadEnvironmentId={EnvironmentId.make("environment-primary")}
        activeThreadId={ThreadId.make("thread-1")}
        activeThreadTitle="Compteur de diff"
        activeProjectName={undefined}
        activeProjectCwd={null}
        openInCwd={null}
        activeProjectScripts={undefined}
        preferredScriptId={null}
        keybindings={EMPTY_KEYBINDINGS}
        availableEditors={[]}
        rightPanelOpen={false}
        gitCwd={null}
        threadDiffAdditions={threadDiffAdditions}
        threadDiffDeletions={threadDiffDeletions}
        onNewThreadInProject={() => {}}
        onOpenThreadDiff={() => {}}
        onRunProjectScript={() => {}}
        onAddProjectScript={async () => undefined as never}
        onUpdateProjectScript={async () => undefined as never}
        onDeleteProjectScript={async () => undefined as never}
      />,
    );
  }

  it("affiche le total du fil, en compact, entre le titre et les contrôles", () => {
    const markup = renderHeader(22_575, 181);

    expect(markup).toContain("+23k");
    expect(markup).toContain("-181");
    // La place compte autant que le chiffre : le compteur se lit dans la
    // foulée du titre, pas noyé dans la barre d'actions de droite.
    expect(markup.indexOf("data-chat-header-thread-diff")).toBeGreaterThan(
      markup.indexOf("Compteur de diff"),
    );
    expect(markup.indexOf("data-chat-header-thread-diff")).toBeLessThan(
      markup.indexOf("data-chat-header-actions"),
    );
  });

  it("reste cliquable et nommé pour qui n'a que le lecteur d'écran", () => {
    const markup = renderHeader(12, 3);

    expect(markup).toContain('aria-label="Open diffs: 12 additions, 3 deletions in this thread"');
    expect(markup).toMatch(/<button[^>]*data-chat-header-thread-diff/);
  });

  it("disparaît entièrement à +0/−0", () => {
    const markup = renderHeader(0, 0);

    expect(markup).not.toContain("data-chat-header-thread-diff");
    // Le titre, lui, reste : c'est bien le compteur qui s'efface, pas l'en-tête.
    expect(markup).toContain("Compteur de diff");
  });
});
