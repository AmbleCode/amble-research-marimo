import { describe, expect, it } from "vitest";
import {
  listNotebooks,
  notebookPath,
  notebookStatus,
  openNotebook,
  scopeSchema,
  startNotebook,
  statusSchema,
  stopNotebook,
} from "./notebooks";

describe("notebookPath", () => {
  const ok = (value: string) => notebookPath.safeParse(value).success;
  it("accepts project-relative Python files", () => {
    for (const value of [
      "a.py",
      "dir/sub/analysis.py",
      "with space/n.py",
      "ünï.py",
      "a".repeat(597) + ".py",
    ])
      expect(ok(value), value).toBe(true);
  });
  it("refuses other extensions, absolute and drive paths, backslashes and colons", () => {
    for (const value of [
      "a.txt",
      "a.py.txt",
      "a",
      ".py/x",
      "/a.py",
      "C:/a.py",
      "a\\b.py",
      "a:b.py",
      "http://x/a.py",
      "~/a.py.sh",
    ])
      expect(ok(value), value).toBe(false);
  });
  it("refuses traversal, empty segments, dot segments and control characters", () => {
    for (const value of [
      "../a.py",
      "a/../b.py",
      "a/./b.py",
      "a//b.py",
      "a/.py/",
      "a\tb.py",
      "a\nb.py",
      "a\0b.py",
      "\u001fa.py",
    ])
      expect(ok(value), value).toBe(false);
  });
  it("bounds the length at 600 characters", () => {
    expect(ok("a".repeat(597) + ".py")).toBe(true);
    expect(ok("a".repeat(598) + ".py")).toBe(false);
    expect(ok("")).toBe(false);
  });
});

describe("contracts", () => {
  it("keep the wire names", () => {
    expect(
      [listNotebooks, notebookStatus, startNotebook, stopNotebook, openNotebook].map((r) => r.name),
    ).toEqual(["marimo.list", "marimo.status", "marimo.start", "marimo.stop", "marimo.open"]);
  });
  it("require both project and workspace ids with bounded length", () => {
    expect(scopeSchema.safeParse({ projectId: "p", workspaceId: "w" }).success).toBe(true);
    expect(scopeSchema.safeParse({ projectId: "p" }).success).toBe(false);
    expect(scopeSchema.safeParse({ projectId: "", workspaceId: "w" }).success).toBe(false);
    expect(scopeSchema.safeParse({ projectId: "p".repeat(201), workspaceId: "w" }).success).toBe(
      false,
    );
  });
  it("list defaults to the project root and start insists on a valid notebook", () => {
    expect(listNotebooks.input.parse({ projectId: "p", workspaceId: "w" }).folder).toBe("");
    expect(
      startNotebook.input.safeParse({ projectId: "p", workspaceId: "w", notebook: "../x.py" })
        .success,
    ).toBe(false);
    expect(startNotebook.input.safeParse({ projectId: "p", workspaceId: "w" }).success).toBe(false);
  });
  it("status output admits only the four states and bounded messages", () => {
    for (const state of ["stopped", "starting", "running", "failed"])
      expect(statusSchema.safeParse({ notebook: null, state, message: "" }).success).toBe(true);
    expect(statusSchema.safeParse({ notebook: null, state: "paused", message: "" }).success).toBe(
      false,
    );
    expect(
      statusSchema.safeParse({ notebook: null, state: "running", message: "x".repeat(501) })
        .success,
    ).toBe(false);
    expect(
      statusSchema.safeParse({ notebook: "../x.py", state: "running", message: "" }).success,
    ).toBe(false);
  });
  it("list output holds at most 100 notebooks", () => {
    const session = { notebook: null, state: "stopped", message: "" };
    const files = (n: number) => Array.from({ length: n }, (_, i) => `n${i}.py`);
    expect(
      listNotebooks.output.safeParse({ notebooks: files(100), truncated: false, session }).success,
    ).toBe(true);
    expect(
      listNotebooks.output.safeParse({ notebooks: files(101), truncated: false, session }).success,
    ).toBe(false);
  });
  it("open returns only a URL and nothing else", () => {
    expect(
      openNotebook.output.safeParse({ url: "http://127.0.0.1:1/?access_token=t" }).success,
    ).toBe(true);
    expect(openNotebook.output.safeParse({ url: "not a url" }).success).toBe(false);
  });
  it("the capability URL never appears in list or status output shapes", () => {
    expect(Object.keys(statusSchema.shape)).toEqual(["notebook", "state", "message"]);
    expect(Object.keys(listNotebooks.output.shape)).toEqual(["notebooks", "truncated", "session"]);
  });
});
