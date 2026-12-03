import type { PluginClientContext, PluginWorkspacePanelProps } from "@amble/plugin/client";
import { NotebookPanel, type NotebookDrafts } from "./client/notebooks";

export default function contribute(client: PluginClientContext) {
  const drafts: NotebookDrafts = new Map();
  const removePanel = client.addWorkspacePanel({
    id: "notebooks",
    title: "Notebooks",
    icon: "NotebookPen",
    context: "workspace",
    Component: (props: PluginWorkspacePanelProps) => <NotebookPanel {...props} drafts={drafts} />,
  });
  const removeCommand = client.addCommandCenterItem({
    id: "open-notebooks",
    title: "Open marimo notebooks",
    icon: "NotebookPen",
    context: "workspace",
    onSelect: ({ openPanel }) => openPanel("notebooks"),
  });
  return () => {
    removePanel();
    removeCommand();
    drafts.clear();
  };
}
