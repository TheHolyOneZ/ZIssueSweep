import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const dir = new URL("../src/bindings/", import.meta.url).pathname;
for (const file of readdirSync(dir).filter((f) => f.endsWith(".ts"))) {
  const path = join(dir, file);
  const text = readFileSync(path, "utf8");
  const stripped = text
    .split("\n")
    .filter((line) => !line.trimStart().startsWith("//"))
    .join("\n")
    .replace(/^\n+/, "");
  if (stripped !== text) writeFileSync(path, stripped);
}
