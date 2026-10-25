export const IS_MAC = typeof navigator !== "undefined" && /Mac|iPhone|iPad/i.test(navigator.platform || navigator.userAgent);
/** "⌘" on Apple platforms, "Ctrl" elsewhere */
export const MOD_LABEL = IS_MAC ? "⌘" : "Ctrl";
const ALT_LABEL = IS_MAC ? "⌥" : "Alt ";

export const shortcutLabel = (s: { key: string }) => `${ALT_LABEL}${s.key}`;
