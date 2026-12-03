import { useRpc, type PluginWorkspacePanelProps } from "@amble/plugin/client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  listNotebooks,
  notebookStatus,
  openNotebook,
  startNotebook,
  stopNotebook,
  type NotebookStatus,
} from "../shared/notebooks";
export interface NotebookDraft {
  folder: string;
  selected: string;
  search?: string;
}
export type NotebookDrafts = Map<string, NotebookDraft>;
export type SelectedNotebookProps = PluginWorkspacePanelProps & {
  id: string;
  projectId: string;
  name: string;
  directory: string;
  drafts: NotebookDrafts;
};
function failureMessage(failure: unknown) {
  if (failure instanceof Error && failure.message.startsWith("MARIMO_UPDATE_REQUIRED:"))
    return "MARIMO_UPDATE_REQUIRED: Update Amble to a host with the public workspace file API.";
  if (failure instanceof Error && failure.message.startsWith("MARIMO_TOOL_MISSING:"))
    return "MARIMO_TOOL_MISSING: Install Python and marimo on the selected computer, then retry. Amble does not install packages.";
  if (failure instanceof Error && failure.message.startsWith("MARIMO_ALREADY_RUNNING:"))
    return "MARIMO_ALREADY_RUNNING: Stop the current notebook before starting another.";
  return "MARIMO_REQUEST_FAILED: This notebook action is unavailable. Confirm Owner access and the selected workspace, then refresh. For a failed start, check Python, marimo and notebook dependencies on the selected computer.";
}
type NotebookAction = { action: "start"; notebook: string } | { action: "stop" | "open" };
function presentation({
  draft,
  files,
  state,
  request,
  pending,
  failed,
}: {
  draft: NotebookDraft;
  files?: string[];
  state?: NotebookStatus;
  request?: NotebookAction;
  pending: boolean;
  failed: boolean;
}) {
  const search = (draft.search ?? "").trim().toLocaleLowerCase();
  const starting = pending && request?.action === "start";
  return {
    starting,
    startingNotebook: starting && request?.action === "start" ? request.notebook : null,
    notebooks: files?.filter((file) => file.toLocaleLowerCase().includes(search)) ?? [],
    notebookState: (file: string) => {
      if (request?.action === "start" && request.notebook === file) {
        if (pending) return "Starting";
        if (failed) return "Error";
      }
      if (!state) return "Status unavailable";
      if (state.notebook !== file) return "Stopped";
      return { stopped: "Stopped", starting: "Starting", running: "Running", failed: "Error" }[
        state.state
      ];
    },
  };
}
function controls({
  pending,
  selectedPresent,
  queryFailed,
  sessionFailed,
  state,
  sameComputer,
}: {
  pending: boolean;
  selectedPresent: boolean;
  queryFailed: boolean;
  sessionFailed: boolean;
  state?: NotebookStatus;
  sameComputer: boolean;
}) {
  return {
    startDisabled: pending || !selectedPresent || queryFailed || sessionFailed,
    openDisabled: pending || state?.state !== "running" || !sameComputer,
  };
}
export function useNotebooks({
  host,
  layout,
  navigation,
  workspaceId,
  projectId,
  id,
  drafts,
}: SelectedNotebookProps) {
  const list = useRpc(listNotebooks),
    status = useRpc(notebookStatus),
    start = useRpc(startNotebook),
    stop = useRpc(stopNotebook),
    open = useRpc(openNotebook);
  const [draft, updateDraft] = useState<NotebookDraft>(
    () => drafts.get(id) ?? { folder: "", selected: "" },
  );
  const [folder, setFolder] = useState(draft.folder),
    [sameComputer, setSameComputer] = useState(false),
    [confirmStop, setConfirmStop] = useState(false);
  const alive = useRef(true),
    visibility = useRef(layout.visible !== false);
  visibility.current = layout.visible !== false;
  const visible = layout.visible !== false;
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const save = useCallback(
    (value: NotebookDraft) => {
      drafts.set(id, value);
      updateDraft(value);
    },
    [drafts, id],
  );
  const scope = { projectId, workspaceId },
    cache = useQueryClient();
  const listKey = ["research-marimo", host.id, projectId, workspaceId, "list", folder],
    statusKey = ["research-marimo", host.id, projectId, workspaceId, "status"];
  const query = useQuery({
    queryKey: listKey,
    queryFn: async ({ signal }) => {
      const result = await list({ ...scope, folder });
      if (signal.aborted) throw new Error("MARIMO_CANCELED");
      return result;
    },
    enabled: visible,
    retry: false,
    refetchOnWindowFocus: false,
  });
  const session = useQuery({
    queryKey: statusKey,
    queryFn: async ({ signal }) => {
      const result = await status(scope);
      if (signal.aborted) throw new Error("MARIMO_CANCELED");
      return result;
    },
    enabled: visible,
    retry: false,
    refetchInterval: visible ? 3000 : false,
  });
  const mutation = useMutation({
    mutationFn: async (request: NotebookAction) => {
      if (request.action === "open") {
        if (!sameComputer || !navigation?.openBrowser) throw new Error("MARIMO_DESKTOP_REQUIRED");
        const result = await open(scope);
        if (alive.current && visibility.current)
          navigation.openBrowser({ url: result.url, workspaceId, serverId: host.id });
        return null;
      }
      return request.action === "start"
        ? start({ ...scope, notebook: request.notebook })
        : stop(scope);
    },
    retry: false,
    onSuccess: (result) => {
      if (result) cache.setQueryData(statusKey, result);
      if (alive.current) setConfirmStop(false);
    },
  });
  const failure = mutation.error ?? query.error ?? session.error;
  const state =
    session.isError || query.isError ? undefined : (session.data ?? query.data?.session);
  const running = state?.state === "running" || state?.state === "starting";
  const selectedPresent = !!query.data?.notebooks.includes(draft.selected);
  const view = presentation({
    draft,
    files: query.data?.notebooks,
    state,
    request: mutation.variables,
    pending: mutation.isPending,
    failed: mutation.isError,
  });
  const { refetch: refetchList } = query,
    { refetch: refetchStatus } = session,
    { reset, mutate } = mutation;
  const refresh = useCallback(() => {
    reset();
    if (folder === draft.folder) void refetchList();
    else setFolder(draft.folder);
    void refetchStatus();
  }, [reset, folder, draft.folder, refetchList, refetchStatus]);
  return {
    draft,
    query,
    state,
    ...view,
    statusPending: session.isPending && !query.data,
    missingTool: failure instanceof Error && failure.message.startsWith("MARIMO_TOOL_MISSING:"),
    running,
    sameComputer,
    confirmStop,
    busy: mutation.isPending,
    error: failure ? failureMessage(failure) : null,
    selectedPresent,
    ...controls({
      pending: mutation.isPending,
      selectedPresent,
      queryFailed: query.isError,
      sessionFailed: session.isError,
      state,
      sameComputer,
    }),
    refresh,
    select: useCallback((selected: string) => save({ ...draft, selected }), [save, draft]),
    changeFolder: useCallback((value: string) => save({ ...draft, folder: value }), [save, draft]),
    changeSearch: useCallback((search: string) => save({ ...draft, search }), [save, draft]),
    toggleComputer: useCallback(() => setSameComputer((value) => !value), []),
    askStop: useCallback(() => setConfirmStop(true), []),
    keepRunning: useCallback(() => setConfirmStop(false), []),
    start: useCallback(
      () => mutate({ action: "start", notebook: draft.selected }),
      [mutate, draft.selected],
    ),
    stop: useCallback(() => mutate({ action: "stop" }), [mutate]),
    open: useCallback(() => mutate({ action: "open" }), [mutate]),
  };
}
export type NotebookModel = ReturnType<typeof useNotebooks>;
