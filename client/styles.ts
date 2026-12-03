import { useMemo } from "react";
import type { PluginTheme } from "@amble/plugin";
import { StyleSheet } from "react-native";

// Public plugin themes supply colors only. Match the foundation's 14px base,
// 12px metadata, spacing scale and 8px radius without private app UI imports.
export function useNotebookStyles(theme: PluginTheme, compact: boolean) {
  return useMemo(() => {
    const colors = theme.colors;
    const text = { color: colors.foreground, fontSize: 14 };
    const button = {
      paddingHorizontal: 16,
      paddingVertical: 8,
      minHeight: 44,
      borderRadius: 8,
      borderWidth: 1,
      borderColor: colors.border,
      justifyContent: "center" as const,
      alignItems: "center" as const,
    };
    return StyleSheet.create({
      text,
      muted: { ...text, color: colors.foregroundMuted },
      small: { ...text, color: colors.foregroundMuted, fontSize: 12 },
      title: { ...text, fontSize: 20 },
      heading: { ...text, fontWeight: "500" },
      screen: { flex: 1, backgroundColor: colors.surface0 },
      content: { padding: compact ? 16 : 24, gap: 24 },
      header: { gap: 4 },
      section: { gap: 12 },
      sectionHeader: {
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 8,
      },
      form: { flexDirection: compact ? "column" : "row", alignItems: "stretch", gap: 8 },
      findAction: { justifyContent: "flex-end" },
      field: { flex: 1, minWidth: 0, gap: 4 },
      input: {
        ...text,
        minHeight: 44,
        paddingHorizontal: 12,
        paddingVertical: 8,
        borderWidth: 1,
        borderColor: colors.border,
        borderRadius: 8,
        backgroundColor: colors.surface1,
      },
      list: { borderWidth: 1, borderColor: colors.border, borderRadius: 8, overflow: "hidden" },
      choice: { padding: 12, minHeight: 64, gap: 4, borderWidth: 1, borderColor: "transparent" },
      selectedChoice: { backgroundColor: colors.surface2, borderColor: colors.accent },
      choiceHeader: { flexDirection: "row", alignItems: "center", gap: 12 },
      filename: { ...text, flex: 1, minWidth: 0 },
      button,
      primaryButton: { ...button, backgroundColor: colors.accent, borderColor: colors.accent },
      primaryText: { ...text, color: colors.accentForeground },
      quietButton: {
        ...button,
        borderColor: "transparent",
        alignSelf: "flex-start",
        paddingHorizontal: 0,
      },
      disabled: { opacity: 0.5 },
      pressed: { opacity: 0.7 },
      focused: { borderColor: colors.foreground },
      error: { ...text, color: colors.statusDanger },
      success: { ...text, color: colors.statusSuccess },
      warning: { ...text, color: colors.statusWarning },
      panel: { padding: 16, gap: 12, backgroundColor: colors.surface1, borderRadius: 8 },
      actions: { flexDirection: compact ? "column" : "row", flexWrap: "wrap", gap: 8 },
      checkbox: { ...button, alignItems: "flex-start", paddingHorizontal: 12 },
      divider: { borderTopWidth: 1, borderColor: colors.border, paddingTop: 24, gap: 12 },
      path: { ...text, flexShrink: 1 },
    });
  }, [theme, compact]);
}
export type NotebookStyles = ReturnType<typeof useNotebookStyles>;
