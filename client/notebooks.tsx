import { useWorkspace, type PluginWorkspacePanelProps } from "@amble/plugin/client";
import { useCallback, useRef, useState, type KeyboardEvent } from "react";
import { Platform, Pressable, ScrollView, Text, View } from "react-native";
import { useNotebookStyles, type NotebookStyles } from "./styles";
import { Action, NotebookInput, Path, statusStyle, useControlStyle } from "./notebook-controls";
import {
  useNotebooks,
  type NotebookDrafts,
  type NotebookModel,
  type SelectedNotebookProps,
} from "./use-notebooks";
export type { NotebookDrafts } from "./use-notebooks";

export function NotebookPanel(props: PluginWorkspacePanelProps & { drafts: NotebookDrafts }) {
  const workspace = useWorkspace(props.workspaceId, ({ projectId, name, directory }) => ({
    projectId,
    name,
    directory,
  }));
  const styles = useNotebookStyles(props.theme, props.layout.compact);
  if (!workspace) return <Text style={styles.text}>Select an active workspace.</Text>;
  const id = JSON.stringify([props.host.id, workspace.projectId, props.workspaceId]);
  return <SelectedNotebook key={id} {...props} {...workspace} id={id} />;
}

function NotebookChoice({
  file,
  model,
  styles,
  register,
  navigate,
}: {
  file: string;
  model: NotebookModel;
  styles: NotebookStyles;
  register(file: string, node: View | null): void;
  navigate(file: string, key: string): void;
}) {
  const selected = model.draft.selected === file;
  const feedback = useControlStyle(styles, styles.choice, false, selected);
  const { select: selectNotebook } = model;
  const select = useCallback(() => selectNotebook(file), [selectNotebook, file]);
  const ref = useCallback((node: View | null) => register(file, node), [register, file]);
  const keyDown = useCallback(
    (event: KeyboardEvent) => {
      if (
        [" ", "ArrowDown", "ArrowUp", "ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)
      ) {
        event.preventDefault();
        navigate(file, event.key);
      }
    },
    [navigate, file],
  );
  const keyboardProps = Platform.OS === "web" ? { onKeyDown: keyDown } : {};
  const status = model.notebookState(file);
  const folder = file.includes("/") ? file.slice(0, file.lastIndexOf("/")) : "Workspace root";
  return (
    <Pressable
      ref={ref}
      accessibilityRole="radio"
      accessibilityLabel={file}
      accessibilityHint={`${status}. Select this notebook; starting is a separate action.`}
      aria-checked={selected}
      onPress={select}
      {...feedback}
      {...keyboardProps}
    >
      <View style={styles.choiceHeader}>
        <Text style={styles.filename} numberOfLines={1}>
          {file.split("/").pop()}
        </Text>
        <Text style={statusStyle(status, styles)}>{status}</Text>
      </View>
      <Text numberOfLines={1} style={styles.small}>
        {selected ? "Selected · " : ""}
        {folder}
      </Text>
    </Pressable>
  );
}

function NotebookResults({ model, styles }: { model: NotebookModel; styles: NotebookStyles }) {
  const { changeSearch, select, notebooks } = model;
  const choices = useRef(new Map<string, View>());
  const register = useCallback((file: string, node: View | null) => {
    if (node) choices.current.set(file, node);
    else choices.current.delete(file);
  }, []);
  const navigate = useCallback(
    (file: string, key: string) => {
      const offsets: Record<string, number> = {
        ArrowDown: 1,
        ArrowRight: 1,
        ArrowUp: -1,
        ArrowLeft: -1,
      };
      let index =
        (notebooks.indexOf(file) + (offsets[key] ?? 0) + notebooks.length) % notebooks.length;
      if (key === "Home") index = 0;
      if (key === "End") index = notebooks.length - 1;
      const next = notebooks[index];
      select(next);
      choices.current.get(next)?.focus();
    },
    [notebooks, select],
  );
  const clear = useCallback(() => changeSearch(""), [changeSearch]);
  if (model.query.data?.notebooks.length === 0)
    return (
      <View style={styles.panel}>
        <Text style={styles.text}>No marimo notebooks found</Text>
        <Text style={styles.muted}>
          Save an existing marimo .py notebook in this workspace, or choose a different folder. Then
          choose Find notebooks.
        </Text>
      </View>
    );
  if (model.notebooks.length === 0)
    return (
      <View style={styles.panel}>
        <Text accessibilityLiveRegion="polite" style={styles.text}>
          No notebooks match your search
        </Text>
        <Action label="Clear search" onPress={clear} styles={styles} />
      </View>
    );
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel="Notebooks" style={styles.list}>
      {model.notebooks.map((file) => (
        <NotebookChoice
          key={file}
          file={file}
          model={model}
          styles={styles}
          register={register}
          navigate={navigate}
        />
      ))}
    </View>
  );
}
function Discovery({ model, styles }: { model: NotebookModel; styles: NotebookStyles }) {
  const total = model.query.data?.notebooks.length;
  return (
    <View style={styles.section}>
      <View style={styles.sectionHeader}>
        <Text accessibilityRole="header" style={styles.heading}>
          1 Find notebook
        </Text>
        {total !== undefined && <Text style={styles.small}>{total} found</Text>}
      </View>
      <View style={styles.form}>
        <View style={styles.field}>
          <Text style={styles.small}>Folder within this workspace</Text>
          <NotebookInput
            styles={styles}
            accessibilityLabel="Notebook folder"
            value={model.draft.folder}
            maxLength={600}
            placeholder="All folders"
            placeholderTextColor={styles.muted.color}
            autoCapitalize="none"
            autoCorrect={false}
            onChangeText={model.changeFolder}
            onSubmitEditing={model.query.isFetching || model.busy ? undefined : model.refresh}
          />
        </View>
        <View style={styles.findAction}>
          <Action
            label={model.query.isFetching ? "Finding notebooks..." : "Find notebooks"}
            onPress={model.refresh}
            disabled={model.query.isFetching || model.busy}
            primary={!model.running && (!model.selectedPresent || !!model.error)}
            styles={styles}
          />
        </View>
      </View>
      {model.query.isPending && (
        <Text accessibilityLiveRegion="polite" style={styles.muted}>
          Loading notebooks...
        </Text>
      )}
      {model.query.isError && (
        <Text style={styles.muted}>
          Notebook discovery is unavailable. Check Owner access and the folder, then choose Find
          notebooks to retry.
        </Text>
      )}
      {model.query.data && (
        <>
          <NotebookInput
            styles={styles}
            accessibilityLabel="Filter notebooks"
            value={model.draft.search ?? ""}
            placeholder="Search notebook names or paths"
            placeholderTextColor={styles.muted.color}
            autoCapitalize="none"
            autoCorrect={false}
            onChangeText={model.changeSearch}
          />
          <NotebookResults model={model} styles={styles} />
          {!!model.draft.search && (
            <Text accessibilityLiveRegion="polite" style={styles.small}>
              {model.notebooks.length} of {total} notebooks shown. Search keeps your selection.
            </Text>
          )}
          {model.query.data.truncated && (
            <Text style={styles.muted}>
              Discovery reached a read limit or skipped unavailable files. Choose a narrower folder
              to find more notebooks.
            </Text>
          )}
        </>
      )}
    </View>
  );
}

function lifecycleLabel(model: NotebookModel, file: string | null | undefined) {
  if (model.starting) return "Starting";
  if (file) return model.notebookState(file);
  if (model.statusPending) return "Checking status...";
  if (model.state) return "Stopped";
  return "Status unavailable";
}
function lifecycleNotebook(model: NotebookModel) {
  if (model.starting) return model.startingNotebook;
  if (model.running) return model.state?.notebook;
  return model.draft.selected || model.state?.notebook;
}
function Lifecycle({
  model,
  directory,
  styles,
}: {
  model: NotebookModel;
  directory: string;
  styles: NotebookStyles;
}) {
  const file = lifecycleNotebook(model);
  const label = lifecycleLabel(model, file);
  return (
    <View style={styles.divider}>
      <Text accessibilityRole="header" style={styles.heading}>
        2 Start
      </Text>
      <View style={styles.panel}>
        <Text
          testID="notebook-server-status"
          accessibilityLiveRegion="polite"
          style={statusStyle(label, styles)}
        >
          {label}
        </Text>
        {file ? (
          <Path key={file} file={file} directory={directory} styles={styles} />
        ) : (
          <Text style={styles.muted}>Select a discovered notebook to start.</Text>
        )}
        {model.state && <Text style={styles.muted}>{model.state.message}</Text>}
        {!model.running && (
          <Action
            label={model.starting ? "Starting..." : "Start selected notebook"}
            onPress={model.start}
            disabled={model.startDisabled}
            primary={model.selectedPresent && !model.error}
            styles={styles}
          />
        )}
        {model.running &&
          model.draft.selected &&
          model.draft.selected !== model.state?.notebook && (
            <Text style={styles.muted}>
              Another notebook is selected. Stop the current notebook before starting it.
            </Text>
          )}
        {model.running && !model.confirmStop && (
          <Action
            label="Stop notebook…"
            onPress={model.askStop}
            disabled={model.busy}
            styles={styles}
          />
        )}
        {model.confirmStop && (
          <View style={styles.section}>
            <Text accessibilityRole="alert" style={styles.text}>
              Stop this notebook&apos;s Python kernel? Unsaved editor input may be lost.
            </Text>
            <View style={styles.actions}>
              <Action
                label="Stop notebook"
                onPress={model.stop}
                disabled={model.busy}
                styles={styles}
              />
              <Action
                label="Keep running"
                onPress={model.keepRunning}
                disabled={model.busy}
                styles={styles}
              />
            </View>
          </View>
        )}
      </View>
      <Text style={styles.small}>
        Closing this panel keeps the notebook running. Stopping interrupts its kernel; saved .py
        edits remain with marimo. Disabling the plugin or archiving this workspace stops its owned
        server.
      </Text>
    </View>
  );
}

function Editor({
  model,
  styles,
  available,
}: {
  model: NotebookModel;
  styles: NotebookStyles;
  available: boolean;
}) {
  const feedback = useControlStyle(styles, styles.checkbox);
  const { toggleComputer } = model;
  const keyDown = useCallback(
    (event: KeyboardEvent) => {
      if (event.key === " ") {
        event.preventDefault();
        toggleComputer();
      }
    },
    [toggleComputer],
  );
  const keyboardProps = Platform.OS === "web" ? { onKeyDown: keyDown } : {};
  return (
    <View style={styles.divider}>
      <Text accessibilityRole="header" style={styles.heading}>
        3 Open
      </Text>
      <Text style={styles.muted}>
        The editor opens on the desktop viewing this panel. Remote computers and phones can find,
        start and stop notebooks, but cannot open the editor here.
      </Text>
      {available ? (
        <>
          <Pressable
            accessibilityRole="checkbox"
            accessibilityLabel="The selected computer is this desktop"
            aria-checked={model.sameComputer}
            onPress={model.toggleComputer}
            {...feedback}
            {...keyboardProps}
          >
            <Text style={styles.text}>
              {model.sameComputer ? "Confirmed: " : "Confirm: "}The selected computer is this
              desktop
            </Text>
          </Pressable>
          <Action
            label="Open editor on this desktop"
            onPress={model.open}
            disabled={model.openDisabled}
            primary={model.state?.state === "running" && !model.confirmStop}
            styles={styles}
          />
          <Text style={styles.small}>
            {model.state?.state !== "running" ? "Start a notebook first. " : ""}
            {!model.sameComputer
              ? "Confirm this is the same computer before opening a loopback editor."
              : "Do not share the editor URL."}
          </Text>
        </>
      ) : (
        <Text style={styles.text}>
          To edit the notebook, use Amble desktop on the computer running marimo.
        </Text>
      )}
    </View>
  );
}

function Setup({ required, styles }: { required: boolean; styles: NotebookStyles }) {
  const [expanded, setExpanded] = useState(false);
  const toggle = useCallback(() => setExpanded((value) => !value), []);
  return (
    <View style={styles.divider}>
      {required ? (
        <Text accessibilityRole="header" style={styles.heading}>
          Python and marimo setup required
        </Text>
      ) : (
        <Action
          label="Python and marimo setup"
          expanded={expanded}
          onPress={toggle}
          quiet
          styles={styles}
        />
      )}
      {(required || expanded) && (
        <View style={styles.panel}>
          <Text style={styles.text}>Prepare the computer running this workspace</Text>
          <Text style={styles.muted}>
            Install Python on the selected computer and make its executable available on
            Amble&apos;s PATH. In that Python environment, install marimo from a terminal:
          </Text>
          <Text selectable style={styles.text}>
            Windows: python.exe -m pip install marimo
          </Text>
          <Text selectable style={styles.text}>
            macOS / Linux: python3 -m pip install marimo
          </Text>
          <Text style={styles.muted}>Check that the same Python can run marimo:</Text>
          <Text selectable style={styles.text}>
            Windows: python.exe -I -m marimo --version
          </Text>
          <Text selectable style={styles.text}>
            macOS / Linux: python3 -I -m marimo --version
          </Text>
          <Text style={styles.muted}>
            Then choose Find notebooks and Start selected notebook to retry. Amble does not install
            packages or change PATH. Notebook dependencies must also be installed in this
            environment.
          </Text>
        </View>
      )}
    </View>
  );
}

function SelectedNotebook(props: SelectedNotebookProps) {
  const model = useNotebooks(props),
    styles = useNotebookStyles(props.theme, props.layout.compact);
  return (
    <ScrollView
      style={styles.screen}
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={styles.content}
    >
      <View style={styles.header}>
        <Text accessibilityRole="header" style={styles.title}>
          Notebooks
        </Text>
        <Text style={styles.text}>{props.name}</Text>
        <Text style={styles.muted}>{props.host.label} · Owner access</Text>
        <Text style={styles.small}>
          Start a trusted marimo Python notebook on this computer. Its editor runs Python with your
          host account&apos;s access.
        </Text>
      </View>
      {model.error && (
        <Text accessibilityRole="alert" style={styles.error}>
          {model.error}
        </Text>
      )}
      {model.missingTool && <Setup required styles={styles} />}
      <Discovery model={model} styles={styles} />
      <Lifecycle model={model} directory={props.directory} styles={styles} />
      <Editor
        model={model}
        styles={styles}
        available={!!props.navigation?.openBrowser && props.layout.platform === "web"}
      />
      {!model.missingTool && <Setup required={false} styles={styles} />}
    </ScrollView>
  );
}
