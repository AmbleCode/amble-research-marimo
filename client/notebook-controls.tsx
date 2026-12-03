import { useCallback, useMemo, useState } from "react";
import {
  Pressable,
  Text,
  TextInput,
  View,
  type PressableStateCallbackType,
  type ViewStyle,
  type TextInputProps,
} from "react-native";
import type { NotebookStyles } from "./styles";

export function useControlStyle(
  styles: NotebookStyles,
  base: ViewStyle,
  disabled = false,
  selected = false,
) {
  const [focused, setFocused] = useState(false);
  return {
    onFocus: useCallback(() => setFocused(true), []),
    onBlur: useCallback(() => setFocused(false), []),
    style: useCallback(
      ({ pressed }: PressableStateCallbackType) => [
        base,
        selected && styles.selectedChoice,
        focused && styles.focused,
        disabled && styles.disabled,
        pressed && styles.pressed,
      ],
      [base, selected, focused, disabled, styles],
    ),
  };
}
export function statusStyle(status: string, styles: NotebookStyles) {
  if (status === "Running") return styles.success;
  if (status === "Error") return styles.error;
  if (status === "Starting") return styles.warning;
  return styles.muted;
}
export function NotebookInput({ styles, ...props }: TextInputProps & { styles: NotebookStyles }) {
  const [focused, setFocused] = useState(false);
  const focus = useCallback(() => setFocused(true), []);
  const blur = useCallback(() => setFocused(false), []);
  const style = useMemo(() => [styles.input, focused && styles.focused], [styles, focused]);
  return <TextInput {...props} onFocus={focus} onBlur={blur} style={style} />;
}

// General buttons are not exposed by the public plugin SDK. Keep feedback and
// 44px targets here; do not reach into the application's private components.
export function Action({
  label,
  onPress,
  disabled = false,
  primary = false,
  quiet = false,
  expanded,
  styles,
}: {
  label: string;
  onPress(): void;
  disabled?: boolean;
  primary?: boolean;
  quiet?: boolean;
  expanded?: boolean;
  styles: NotebookStyles;
}) {
  let base = styles.button;
  if (quiet) base = styles.quietButton;
  if (primary) base = styles.primaryButton;
  const feedback = useControlStyle(styles, base, disabled);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      aria-disabled={disabled}
      aria-expanded={expanded}
      disabled={disabled}
      onPress={onPress}
      {...feedback}
    >
      <Text style={primary ? styles.primaryText : styles.text}>{label}</Text>
    </Pressable>
  );
}

export function Path({
  file,
  directory,
  styles,
}: {
  file: string;
  directory: string;
  styles: NotebookStyles;
}) {
  const [expanded, setExpanded] = useState(false);
  const toggle = useCallback(() => setExpanded((value) => !value), []);
  const separator = directory?.includes("\\") ? "\\" : "/";
  const full = directory
    ? `${directory.replace(/[\\/]$/, "")}${separator}${file.replace(/\//g, separator)}`
    : file;
  return (
    <View style={styles.section}>
      <Text style={styles.path}>{file}</Text>
      <Action
        label={expanded ? "Hide full path" : "Show full path"}
        expanded={expanded}
        onPress={toggle}
        quiet
        styles={styles}
      />
      {expanded && (
        <Text selectable style={styles.path}>
          {full}
        </Text>
      )}
    </View>
  );
}
