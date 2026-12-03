import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { PluginRpcProvider, PluginClientStateProvider } from "@amble/plugin/client/host";
import type { PluginWorkspaceSnapshot } from "@amble/plugin";
import type { NotebookStatus } from "../shared/notebooks";
import { test, expect, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { darkTheme, lightTheme } from "../../../packages/app/src/styles/theme";
import { toPluginTheme } from "../../../packages/app/src/plugins/theme";
import { NotebookPanel, type NotebookDrafts } from "./notebooks";

const notebook = "notebooks/long-research-analysis-with-readable-workspace-context.py";
const stopped: NotebookStatus = {
  notebook: null,
  state: "stopped",
  message: "No notebook server started by this plugin.",
};
function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
function fixture() {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  const container = document.createElement("div");
  container.style.cssText = "height:740px;display:flex;flex-direction:column";
  document.body.appendChild(container);
  const root = createRoot(container),
    drafts: NotebookDrafts = new Map();
  const cache = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const browser = vi.fn(),
    calls: Array<{ name: string; input: unknown }> = [];
  const data = {
    state: { ...stopped },
    workspace: "w",
    host: "host",
    failure: "",
    startFailure: "",
    notebooks: [notebook, "second.py"],
    truncated: false,
    listWait: null as Promise<void> | null,
    startWait: null as Promise<void> | null,
    openWait: null as Promise<void> | null,
  };
  const source = {
    subscribe: () => () => {},
    getWorkspace: (id: string) =>
      ({
        id,
        projectId: "p",
        directory: "C:\\Research",
        name: "Research workspace with a long meaningful name",
      }) as PluginWorkspaceSnapshot,
    getAgent: () => null,
  };
  const invoke = async (name: string, input: unknown) => {
    calls.push({ name, input });
    if (data.failure) throw new Error(data.failure);
    if (name === "marimo.list") {
      if (data.listWait) await data.listWait;
      return { notebooks: data.notebooks, truncated: data.truncated, session: data.state };
    }
    if (name === "marimo.start") {
      if (data.startWait) await data.startWait;
      if (data.startFailure) throw new Error(data.startFailure);
      data.state = {
        state: "running",
        notebook: (input as { notebook: string }).notebook,
        message: "Notebook server is responding on the selected computer.",
      };
      return data.state;
    }
    if (name === "marimo.stop") {
      data.state = { ...stopped };
      return data.state;
    }
    if (name === "marimo.open") {
      if (data.openWait) await data.openWait;
      return { url: "http://127.0.0.1:4321/?access_token=PRIVATE" };
    }
    return data.state;
  };
  const render = async (
    compact = false,
    desktop = true,
    visible = true,
    light = false,
    width?: number,
  ) => {
    await page.viewport(width ?? (compact ? 390 : 1100), 820);
    let panelWidth = compact ? 360 : 900;
    if (width) panelWidth = width - 24;
    container.style.width = `${panelWidth}px`;
    await act(async () =>
      root.render(
        createElement(
          QueryClientProvider,
          { client: cache },
          createElement(
            PluginClientStateProvider,
            { source },
            createElement(
              PluginRpcProvider,
              { invoke },
              createElement(NotebookPanel, {
                context: "workspace",
                workspaceId: data.workspace,
                drafts,
                theme: toPluginTheme(light ? lightTheme : darkTheme),
                host: { id: data.host, label: "Research computer" },
                layout: { compact, platform: compact ? "ios" : "web", visible },
                navigation: desktop
                  ? { openBrowser: browser, openAgent() {}, openWorkspace() {} }
                  : undefined,
              }),
            ),
          ),
        ),
      ),
    );
  };
  const screenshot = async (name: string) => {
    // Capture the whole settled panel, rather than losing Open below the fold.
    const scroll = container.firstElementChild as HTMLElement;
    const height = container.style.height;
    container.style.height = `${scroll.scrollHeight}px`;
    await page.viewport(window.innerWidth, scroll.scrollHeight + 24);
    await act(async () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())));
    await page.screenshot({ path: `screenshots/${name}.png`, element: container });
    container.style.height = height;
  };
  const close = async () => {
    await act(async () => root.unmount());
    cache.clear();
    container.remove();
  };
  return { container, data, drafts, cache, browser, calls, render, screenshot, close };
}
const radio = (file = notebook) => page.getByRole("radio", { name: file, exact: true });
const button = (name: string) => page.getByRole("button", { name, exact: true });
const serverStatus = () => page.getByTestId("notebook-server-status");

test("themed panel retains discover/select/start/open/confirmed stop and workspace drafts", async () => {
  const f = fixture();
  try {
    await f.render();
    await expect.element(radio()).toBeVisible();
    await expect.element(page.getByRole("heading", { name: "1 Find notebook" })).toBeVisible();
    await page.getByRole("textbox", { name: "Notebook folder" }).fill("notebooks");
    await radio().click();
    expect(f.calls.filter((call) => call.name === "marimo.start")).toHaveLength(0);
    await button("Start selected notebook").click();
    await expect.element(serverStatus()).toHaveTextContent("Running");
    expect(f.calls.find((entry) => entry.name === "marimo.start")?.input).toEqual({
      projectId: "p",
      workspaceId: "w",
      notebook,
    });
    await expect.element(button("Open editor on this desktop")).toBeDisabled();
    await page.getByRole("checkbox", { name: "The selected computer is this desktop" }).click();
    await button("Open editor on this desktop").click();
    await vi.waitFor(() =>
      expect(f.browser).toHaveBeenCalledWith({
        url: "http://127.0.0.1:4321/?access_token=PRIVATE",
        workspaceId: "w",
        serverId: "host",
      }),
    );
    expect(f.container.textContent).not.toContain("PRIVATE");
    await f.screenshot("desktop");
    await f.render(true, false);
    expect(f.container.scrollWidth).toBeLessThanOrEqual(360);
    await expect
      .element(page.getByRole("textbox", { name: "Notebook folder" }))
      .toHaveValue("notebooks");
    await expect
      .element(
        page.getByText("To edit the notebook, use Amble desktop on the computer running marimo."),
      )
      .toBeInTheDocument();
    expect(button("Open editor on this desktop").query()).toBeNull();
    await f.screenshot("compact");
    await button("Stop notebook…").click();
    await expect
      .element(
        page.getByText("Stop this notebook's Python kernel? Unsaved editor input may be lost."),
      )
      .toBeVisible();
    expect(f.calls.filter((entry) => entry.name === "marimo.stop")).toHaveLength(0);
    await button("Keep running").click();
    await button("Stop notebook…").click();
    await button("Stop notebook").click();
    await expect.element(serverStatus()).toHaveTextContent("Stopped");
    f.data.workspace = "w2";
    f.data.notebooks = [];
    await f.render(true, false);
    await expect.element(page.getByRole("textbox", { name: "Notebook folder" })).toHaveValue("");
    await expect
      .element(page.getByText("No marimo notebooks found", { exact: true }))
      .toBeVisible();
    await f.screenshot("empty");
    f.data.workspace = "w";
    f.data.notebooks = [notebook, "second.py"];
    await f.render(true, false);
    await expect
      .element(page.getByRole("textbox", { name: "Notebook folder" }))
      .toHaveValue("notebooks");
    f.data.failure = "private password /outside/secret.py";
    await button("Find notebooks").click();
    await expect.element(page.getByRole("alert")).toBeVisible();
    expect(f.container.textContent).not.toMatch(/private password|outside\/secret/);
    await expect.element(button("Start selected notebook")).toBeDisabled();
    await f.screenshot("error");
    f.data.failure = "";
    await button("Find notebooks").click();
    await expect.element(radio()).toBeVisible();
    await button("Start selected notebook").click();
    await expect.element(serverStatus()).toHaveTextContent("Running");
  } finally {
    await f.close();
  }
});

test("search retains selection, paths disclose on demand, keyboard works and compact light text fits", async () => {
  const f = fixture();
  try {
    f.data.truncated = true;
    await f.render();
    await expect.element(radio()).toBeVisible();
    await act(async () => (radio().element() as HTMLElement).focus());
    await userEvent.keyboard("{Enter}");
    await expect.element(radio()).toHaveAttribute("aria-checked", "true");
    await userEvent.keyboard("{ArrowDown}");
    await expect.element(radio("second.py")).toHaveAttribute("aria-checked", "true");
    expect(document.activeElement).toBe(radio("second.py").element());
    await userEvent.keyboard("{Home}");
    await expect.element(radio()).toHaveAttribute("aria-checked", "true");
    const findCount = f.calls.filter((call) => call.name === "marimo.list").length;
    await page.getByRole("textbox", { name: "Filter notebooks" }).fill("SECOND");
    expect(radio().query()).toBeNull();
    await expect.element(radio("second.py")).toBeVisible();
    expect(f.calls.filter((call) => call.name === "marimo.list")).toHaveLength(findCount);
    await expect.element(button("Start selected notebook")).not.toBeDisabled();
    await page.getByRole("textbox", { name: "Filter notebooks" }).fill("no matches");
    await expect.element(page.getByText("No notebooks match your search")).toBeVisible();
    await button("Clear search").click();
    await expect.element(radio()).toHaveAttribute("aria-checked", "true");
    await expect.element(page.getByText(/Discovery reached a read limit/)).toBeVisible();
    expect(f.container.textContent).not.toContain("C:\\Research");
    await act(async () => (button("Show full path").element() as HTMLElement).focus());
    await userEvent.keyboard("{Enter}");
    await expect
      .element(page.getByText(`C:\\Research\\${notebook.replaceAll("/", "\\")}`, { exact: true }))
      .toBeVisible();
    await button("Hide full path").click();
    await f.render(true, true, true, true, 320);
    // Even a malformed navigation prop must not offer editor opening on phones.
    expect(button("Open editor on this desktop").query()).toBeNull();
    expect(f.container.scrollWidth).toBeLessThanOrEqual(296);
    await button("Show full path").click();
    for (const element of f.container.querySelectorAll<HTMLElement>("*")) {
      const containsText = Array.from(element.childNodes).some(
        (node) => node.nodeType === Node.TEXT_NODE && node.textContent?.trim(),
      );
      if (
        (containsText || element.matches("input, textarea")) &&
        getComputedStyle(element).fontSize
      )
        element.style.fontSize = `${parseFloat(getComputedStyle(element).fontSize) * 2}px`;
    }
    expect(f.container.scrollWidth).toBeLessThanOrEqual(296);
    await f.screenshot("compact-light-large-text");
    await page.getByRole("textbox", { name: "Filter notebooks" }).fill("research");
    f.data.workspace = "w2";
    await f.render();
    await expect.element(page.getByRole("textbox", { name: "Filter notebooks" })).toHaveValue("");
    f.data.workspace = "w";
    await f.render();
    await expect.element(radio()).toHaveAttribute("aria-checked", "true");
    await expect
      .element(page.getByRole("textbox", { name: "Filter notebooks" }))
      .toHaveValue("research");
  } finally {
    await f.close();
  }
});

test("loading, starting, error and missing-runtime recovery stay explicit without automatic installation", async () => {
  const f = fixture(),
    listing = deferred(),
    starting = deferred();
  try {
    f.data.listWait = listing.promise;
    await f.render();
    await expect.element(page.getByText("Loading notebooks...", { exact: true })).toBeVisible();
    await expect.element(button("Start selected notebook")).toBeDisabled();
    listing.resolve();
    f.data.listWait = null;
    await expect.element(radio()).toBeVisible();
    await radio().click();
    f.data.startWait = starting.promise;
    f.data.startFailure = "MARIMO_TOOL_MISSING: secret /outside/path";
    await button("Start selected notebook").click();
    await expect.element(serverStatus()).toHaveTextContent("Starting");
    await expect.element(button("Starting...")).toBeDisabled();
    await expect.element(button("Open editor on this desktop")).toBeDisabled();
    expect(radio().element().textContent).toContain("Starting");
    await radio("second.py").click();
    await expect.element(page.getByText(notebook, { exact: true })).toBeVisible();
    expect(f.calls.find((call) => call.name === "marimo.start")?.input).toEqual({
      projectId: "p",
      workspaceId: "w",
      notebook,
    });
    await radio().click();
    starting.resolve();
    f.data.startWait = null;
    await expect.element(serverStatus()).toHaveTextContent("Error");
    await expect
      .element(page.getByRole("heading", { name: "Python and marimo setup required" }))
      .toBeVisible();
    await expect
      .element(page.getByText("Windows: python.exe -m pip install marimo", { exact: true }))
      .toBeVisible();
    expect(f.container.textContent).not.toMatch(/secret|outside\/path/);
    expect(
      f.calls.every((call) => ["marimo.list", "marimo.status", "marimo.start"].includes(call.name)),
    ).toBe(true);
    await f.screenshot("setup");
    f.data.startFailure = "";
    await button("Find notebooks").click();
    await expect.element(radio()).toBeVisible();
    await button("Start selected notebook").click();
    await expect.element(serverStatus()).toHaveTextContent("Running");
    // Discovery may change without hiding the owned running notebook or Stop.
    f.data.notebooks = ["second.py"];
    await button("Find notebooks").click();
    await expect.element(radio("second.py")).toBeVisible();
    await expect.element(button("Stop notebook…")).toBeInTheDocument();
    await radio("second.py").click();
    await expect
      .element(
        page.getByText(
          "Another notebook is selected. Stop the current notebook before starting it.",
        ),
      )
      .toBeVisible();
  } finally {
    listing.resolve();
    starting.resolve();
    await f.close();
  }
});

test("late editor opens are fenced on workspace switch and hide; hidden panels stop status polling", async () => {
  const f = fixture(),
    opening = deferred();
  try {
    f.data.state = {
      state: "running",
      notebook,
      message: "Notebook server is responding on the selected computer.",
    };
    await f.render();
    await expect.element(radio()).toBeVisible();
    await act(async () =>
      (
        page
          .getByRole("checkbox", { name: "The selected computer is this desktop" })
          .element() as HTMLElement
      ).focus(),
    );
    await userEvent.keyboard(" ");
    await expect
      .element(page.getByRole("checkbox", { name: "The selected computer is this desktop" }))
      .toHaveAttribute("aria-checked", "true");
    f.data.openWait = opening.promise;
    await button("Open editor on this desktop").click();
    await vi.waitFor(() => expect(f.calls.some((call) => call.name === "marimo.open")).toBe(true));
    f.data.workspace = "w2";
    await f.render();
    opening.resolve();
    await act(async () => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(f.browser).not.toHaveBeenCalled();
    await expect
      .element(page.getByRole("checkbox", { name: "The selected computer is this desktop" }))
      .toHaveAttribute("aria-checked", "false");
    const hiddenOpen = deferred();
    f.data.openWait = hiddenOpen.promise;
    await page.getByRole("checkbox", { name: "The selected computer is this desktop" }).click();
    await button("Open editor on this desktop").click();
    await f.render(false, true, false);
    hiddenOpen.resolve();
    await act(async () => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(f.browser).not.toHaveBeenCalled();
    const count = f.calls.filter((entry) => entry.name === "marimo.status").length;
    await new Promise((resolve) => setTimeout(resolve, 3200));
    expect(f.calls.filter((entry) => entry.name === "marimo.status")).toHaveLength(count);
  } finally {
    opening.resolve();
    await f.close();
  }
});
