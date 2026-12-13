import "@fontsource-variable/archivo/wdth.css";
import "@fontsource-variable/martian-mono/wdth.css";
import "./styles/app.css";
import "./styles/prose.css";
import { QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

async function boot() {
  if ((import.meta.env.DEV || import.meta.env.VITE_ZIS_MOCK === "1") && !("__TAURI_INTERNALS__" in window)) {
    const fixture = new URLSearchParams(window.location.search).get("fixture");
    if (fixture)
      (globalThis as { __ZIS_FIXTURE__?: unknown }).__ZIS_FIXTURE__ = await fetch(fixture).then((r) =>
        r.json(),
      );
    const mock = await import("./mock/backend");
    mock.install();
  }
  const [{ queryClient }, { App }] = await Promise.all([
    import("./data/client"),
    import("./app/App"),
    import("./actions/defs"),
  ]);
  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <App />
      </QueryClientProvider>
    </StrictMode>,
  );
}

for (const type of ["dragover", "drop"] as const)
  window.addEventListener(type, (e) => {
    if (e.defaultPrevented || !e.dataTransfer?.types.includes("Files")) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "none";
  });

void boot();
