import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";

const root = path.resolve(import.meta.dirname, "..");
const json = (name: string) => JSON.parse(readFileSync(path.join(root, name), "utf8"));
const manifest = json("amble-plugin.json");
const pkg = json("package.json");

describe("amble-plugin.json", () => {
  it("names the add-on and the host range it needs", () => {
    expect(manifest.id).toBe("research-marimo");
    expect(manifest.id).toMatch(/^[a-z0-9][a-z0-9-]*$/);
    expect(manifest.requirements.amble).toMatch(/^>=\d+\.\d+\.\d+ <\d+\.\d+\.\d+$/);
  });
  it("points at an icon that ships", () => {
    expect(existsSync(path.join(root, manifest.icon))).toBe(true);
  });
});

describe("package.json", () => {
  it("ships both entries, the licences and the code directories, but no tests or smoke scripts", () => {
    for (const entry of [
      "amble-plugin.json",
      "index.client.tsx",
      "index.server.ts",
      "client",
      "server",
      "shared",
      "assets",
      "LICENSE",
      "LICENSE-PASEO.txt",
      "NOTICE.md",
    ]) {
      expect(pkg.files, entry).toContain(entry);
      expect(existsSync(path.join(root, entry)), entry).toBe(true);
    }
    expect(pkg.files).toContain("!**/*.test.*");
    expect(pkg.files).toContain("!server/live-smoke.mts");
  });
  it("keeps the host packages as peers, never bundled", () => {
    expect(pkg.dependencies).toBeUndefined();
    expect(Object.keys(pkg.peerDependencies).sort()).toEqual([
      "@amble/plugin",
      "@tanstack/react-query",
      "react",
      "react-native",
      "zod",
    ]);
  });
  it("declares the test scripts", () => {
    expect(pkg.scripts.test).toMatch(/vitest run/);
    expect(pkg.scripts.typecheck).toBeTruthy();
  });
  it("the notice states that no marimo source is bundled", () => {
    const notice = readFileSync(path.join(root, "NOTICE.md"), "utf8");
    expect(notice).toMatch(/includes no marimo/);
    expect(notice).toMatch(/Apache License 2\.0/);
  });
});

describe("client entry", () => {
  it("registers a workspace panel and a command that opens it, and clears drafts on teardown", async () => {
    vi.resetModules();
    vi.doMock("../client/notebooks", () => ({ NotebookPanel: () => null }));
    const { default: contribute } = await import("../index.client");
    const removed: string[] = [];
    let panel: any;
    let command: any;
    const cleanup = contribute({
      addWorkspacePanel: (value: unknown) => ((panel = value), () => removed.push("panel")),
      addCommandCenterItem: (value: unknown) => ((command = value), () => removed.push("command")),
    } as never);
    expect(panel).toMatchObject({ id: "notebooks", context: "workspace", icon: "NotebookPen" });
    expect(command).toMatchObject({ id: "open-notebooks", context: "workspace" });
    const openPanel = vi.fn();
    command.onSelect({ openPanel });
    expect(openPanel).toHaveBeenCalledWith("notebooks");
    // Drafts are shared by the panel instances this entry creates and cleared with it.
    const element = panel.Component({ workspaceId: "w" });
    const drafts: Map<string, unknown> = element.props.drafts;
    drafts.set("k", { folder: "", selected: "" });
    cleanup();
    expect(drafts.size).toBe(0);
    expect(removed.sort()).toEqual(["command", "panel"]);
  });
});
