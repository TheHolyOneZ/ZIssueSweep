export { tv, type VariantProps } from "tailwind-variants";

export function cn(...parts: (string | false | null | undefined)[]): string {
  return parts.filter(Boolean).join(" ");
}
