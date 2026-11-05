export function hashString(value: string): number {
  let h = 2166136261;
  for (let i = 0; i < value.length; i++) {
    h ^= value.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function repoHue(fullName: string): number {
  return hashString(fullName.toLowerCase()) % 360;
}

export function repoColor(fullName: string): string {
  return `oklch(var(--hue-l) var(--hue-c) ${repoHue(fullName)})`;
}

export function normalizeHex(color: string): string {
  const hex = color.replace(/[^0-9a-f]/gi, "");
  if (hex.length === 3) {
    return hex
      .split("")
      .map((c) => c + c)
      .join("")
      .toLowerCase();
  }
  return hex.length === 6 ? hex.toLowerCase() : "ededed";
}

export function hexToRgb(color: string): [number, number, number] {
  const hex = normalizeHex(color);
  return [
    Number.parseInt(hex.slice(0, 2), 16),
    Number.parseInt(hex.slice(2, 4), 16),
    Number.parseInt(hex.slice(4, 6), 16),
  ];
}

export function relativeLuminance(color: string): number {
  const [r, g, b] = hexToRgb(color).map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function readableOn(color: string): "#0b0c0f" | "#ffffff" {
  return relativeLuminance(color) > 0.45 ? "#0b0c0f" : "#ffffff";
}

export function labelStyle(color: string): Record<string, string> {
  const [r, g, b] = hexToRgb(color);
  return {
    "--label-rgb": `${r} ${g} ${b}`,
    "--label-hex": `#${normalizeHex(color)}`,
  };
}

export const LABEL_SWATCHES = [
  "d73a4a",
  "ff7a3d",
  "f9d0c4",
  "fbca04",
  "c8ff3d",
  "0e8a16",
  "3ddc97",
  "006b75",
  "3de0ff",
  "1d76db",
  "0052cc",
  "5319e7",
  "b48cff",
  "ff5fa2",
  "e99695",
  "bfdadc",
  "c5def5",
  "ededed",
  "8b93a1",
  "24292f",
];

export function randomSwatch(seed?: string): string {
  const index = seed
    ? hashString(seed) % LABEL_SWATCHES.length
    : Math.floor(Math.random() * LABEL_SWATCHES.length);
  return LABEL_SWATCHES[index] ?? "ededed";
}
