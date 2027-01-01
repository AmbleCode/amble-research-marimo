import type { PluginServerContext } from "@amble/plugin/server";
import { registerNotebooks } from "./server/notebooks";
import { notebookLaunchTarget } from "./server/paths";
import { createNotebookProcess } from "./server/process";
import { bundledPython, type RuntimePlaces } from "./server/runtime";

export default function contribute(server: PluginServerContext) {
  // Read structurally: these are typed only in newer @amble/plugin builds.
  const bundled = bundledPython((server as { host?: RuntimePlaces }).host ?? {});
  return registerNotebooks(server, {
    files(context, scope) {
      const gateway = context.amble.files;
      if (!gateway)
        throw new Error(
          "MARIMO_UPDATE_REQUIRED: Update Amble to a host with the public workspace file API.",
        );
      return {
        async inventory(_root, folder) {
          const result = await gateway.list({ ...scope, path: folder || ".", maxEntries: 500 });
          return {
            files: result.entries
              .filter((entry) => entry.kind === "file")
              .map((entry) => entry.path),
            directories: result.entries
              .filter((entry) => entry.kind === "directory")
              .map((entry) => entry.path),
            complete: !result.truncated,
          };
        },
        async read(_root, file) {
          const result = await gateway.read({ ...scope, path: file, maxBytes: 256 * 1024 });
          if (result.kind !== "text") throw new Error("MARIMO_NOTEBOOK_INVALID");
          return Buffer.from(result.bytes).toString("utf8");
        },
        launchTarget: notebookLaunchTarget,
      };
    },
    createProcess: () => createNotebookProcess({ bundled }),
  });
}
