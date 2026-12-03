export const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);

export function formatKeys(keys: string): string[] {
  return keys.split(" ").map((chord) =>
    chord
      .split("+")
      .map((k) => {
        switch (k) {
          case "mod":
            return isMac ? "⌘" : "Ctrl";
          case "shift":
            return isMac ? "⇧" : "Shift";
          case "alt":
            return isMac ? "⌥" : "Alt";
          case "enter":
            return "Enter";
          case "escape":
            return "Esc";
          case "arrowup":
            return "↑";
          case "arrowdown":
            return "↓";
          case "arrowleft":
            return "←";
          case "arrowright":
            return "→";
          case "backspace":
            return "⌫";
          case "space":
            return "Space";
          default:
            return k.length === 1 ? k.toUpperCase() : k[0]!.toUpperCase() + k.slice(1);
        }
      })
      .join(isMac ? "" : "+"),
  );
}
