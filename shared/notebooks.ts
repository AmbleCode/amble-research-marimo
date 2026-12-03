import { defineRpc } from "@amble/plugin";
import { z } from "zod";

export const scopeSchema = z.object({
  projectId: z.string().min(1).max(200),
  workspaceId: z.string().min(1).max(200),
});
export const notebookPath = z
  .string()
  .min(1)
  .max(600)
  .refine(
    (value) =>
      value.endsWith(".py") &&
      !value.startsWith("/") &&
      !/[\\:]/.test(value) &&
      !Array.from(value).some((character) => character.charCodeAt(0) < 32) &&
      value.split("/").every((part) => part !== "" && part !== "." && part !== ".."),
    "Choose a project-relative Python notebook.",
  );
export const statusSchema = z.object({
  notebook: notebookPath.nullable(),
  state: z.enum(["stopped", "starting", "running", "failed"]),
  message: z.string().max(500),
});
export const listNotebooks = defineRpc({
  name: "marimo.list",
  input: scopeSchema.extend({ folder: z.string().max(600).default("") }),
  output: z.object({
    notebooks: z.array(notebookPath).max(100),
    truncated: z.boolean(),
    session: statusSchema,
  }),
});
export const notebookStatus = defineRpc({
  name: "marimo.status",
  input: scopeSchema,
  output: statusSchema,
});
export const startNotebook = defineRpc({
  name: "marimo.start",
  input: scopeSchema.extend({ notebook: notebookPath }),
  output: statusSchema,
});
export const stopNotebook = defineRpc({
  name: "marimo.stop",
  input: scopeSchema,
  output: statusSchema,
});
// A capability URL is only returned for an explicit Owner action, never in list/status data.
export const openNotebook = defineRpc({
  name: "marimo.open",
  input: scopeSchema,
  output: z.object({ url: z.string().max(500).url() }),
});
export type Scope = z.infer<typeof scopeSchema>;
export type NotebookStatus = z.infer<typeof statusSchema>;
