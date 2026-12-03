export function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace("#", "").padEnd(6, "0").slice(0, 6);
  const n = Number.parseInt(h, 16);
  if (Number.isNaN(n)) return [160, 170, 185];
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function luminance([r, g, b]: [number, number, number]) {
  const lin = (c: number) => {
    const v = c / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

function shade(rgb: [number, number, number], k: number): string {
  return rgb.map((c) => Math.round(c * k)).join(" ");
}

export function labelVars(hex: string): Record<string, string> {
  const rgb = hexToRgb(hex);
  const lum = luminance(rgb);
  const day = lum > 0.55 ? shade(rgb, 0.55) : rgb.join(" ");
  const night = lum < 0.04 ? rgb.map((c) => Math.min(255, c + 110)).join(" ") : rgb.join(" ");
  return { "--l-rgb": night, "--l-rgb-day": day };
}

const TYPE_COLORS: Record<string, string> = {
  gray: "#8B949E",
  blue: "#4C8DFF",
  green: "#3DD68C",
  yellow: "#E3B341",
  orange: "#F0883E",
  red: "#FF5A5F",
  pink: "#F778BA",
  purple: "#B48CF2",
};

export function issueTypeColor(color: string | null | undefined): string {
  return TYPE_COLORS[(color ?? "gray").toLowerCase()] ?? TYPE_COLORS.gray!;
}

const GAP_START = 250;
const GAP = 75;

export function safeHue(hue: number): number {
  const h = ((hue % 360) + 360) % 360;
  const x = (h * (360 - GAP)) / 360;
  return Math.round(x < GAP_START ? x : x + GAP);
}

export function hueVars(hue: number): Record<string, string> {
  return { "--hue": String(safeHue(hue)) };
}

export function randomLabelColor(): string {
  const swatches = [
    "d73a4a",
    "e99695",
    "f9d0c4",
    "fbca04",
    "fef2c0",
    "0e8a16",
    "c2e0c6",
    "006b75",
    "1d76db",
    "bfdadc",
    "5319e7",
    "d4c5f9",
    "b60205",
    "cfd3d7",
  ];
  return swatches[Math.floor(Math.random() * swatches.length)] ?? "cfd3d7";
}

export const LABEL_SWATCHES = [
  "b60205",
  "d93f0b",
  "fbca04",
  "0e8a16",
  "006b75",
  "1d76db",
  "0052cc",
  "5319e7",
  "e99695",
  "f9d0c4",
  "fef2c0",
  "c2e0c6",
  "bfdadc",
  "c5def5",
  "bfd4f2",
  "d4c5f9",
];
