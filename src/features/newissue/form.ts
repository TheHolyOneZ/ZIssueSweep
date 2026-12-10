import type { FormField, IssueTemplate } from "@/bindings";

export type FieldValue = string | string[] | boolean[];
export type FormValues = Record<string, FieldValue>;

export const isForm = (t: IssueTemplate | null | undefined): t is IssueTemplate => !!t && t.fields.length > 0;

export function initialValues(t: IssueTemplate): FormValues {
  const out: FormValues = {};
  for (const f of t.fields) {
    if (f.kind === "input" || f.kind === "textarea") out[f.id] = f.value ?? "";
    else if (f.kind === "dropdown") {
      const pick = f.defaultIndex != null ? f.options[f.defaultIndex]?.label : undefined;
      out[f.id] = pick ? [pick] : [];
    } else if (f.kind === "checkboxes") out[f.id] = f.options.map(() => false);
  }
  return out;
}

const NO_RESPONSE = "_No response_";

function section(f: FormField, v: FieldValue | undefined): string | null {
  switch (f.kind) {
    case "markdown":
      return null;
    case "input":
    case "textarea": {
      const text = typeof v === "string" ? v.trim() : "";
      if (!text) return `### ${f.label}\n\n${NO_RESPONSE}`;
      if (f.kind === "textarea" && f.render) return `### ${f.label}\n\n\`\`\`${f.render}\n${text}\n\`\`\``;
      return `### ${f.label}\n\n${text}`;
    }
    case "dropdown": {
      const picked = Array.isArray(v) ? (v as string[]).filter(Boolean) : [];
      return `### ${f.label}\n\n${picked.length ? picked.join(", ") : NO_RESPONSE}`;
    }
    case "checkboxes": {
      const ticks = Array.isArray(v) ? (v as boolean[]) : [];
      const lines = f.options.map((o, i) => `- [${ticks[i] ? "X" : " "}] ${o.label}`);
      return `### ${f.label}\n\n${lines.join("\n")}`;
    }
  }
}

export function formBody(t: IssueTemplate, values: FormValues): string {
  return t.fields
    .map((f) => section(f, values[f.id]))
    .filter((s): s is string => s != null)
    .join("\n\n");
}

export function missing(t: IssueTemplate, values: FormValues): string[] {
  const out: string[] = [];
  for (const f of t.fields) {
    const v = values[f.id];
    if (f.kind === "checkboxes") {
      const ticks = Array.isArray(v) ? (v as boolean[]) : [];
      if (f.options.some((o, i) => o.required && !ticks[i])) out.push(f.id);
      continue;
    }
    if (!f.required) continue;
    if ((f.kind === "input" || f.kind === "textarea") && !(typeof v === "string" && v.trim())) out.push(f.id);
    if (f.kind === "dropdown" && !(Array.isArray(v) && v.length > 0)) out.push(f.id);
  }
  return out;
}

const MAX_URL = 7000;

export function githubNewIssueUrl(opts: {
  host: string;
  fullName: string;
  title: string;
  template?: IssueTemplate | null;
  body?: string;
  values?: FormValues;
}): string {
  const base = `https://${opts.host}/${opts.fullName}/issues/new`;
  const params = new URLSearchParams();
  if (opts.template) params.set("template", opts.template.file);
  if (opts.title.trim()) params.set("title", opts.title.trim());
  const put = (key: string, value: string) => {
    if (!value) return;
    const room = MAX_URL - base.length - params.toString().length - key.length - 2;
    if (room <= 0) return;
    let v = value;
    while (v && encodeURIComponent(v).length > room) v = v.slice(0, Math.floor(v.length * 0.8));
    if (v) params.set(key, v);
  };
  if (isForm(opts.template)) {
    for (const f of opts.template.fields) {
      const v = opts.values?.[f.id];
      if (f.kind === "input" || f.kind === "textarea") put(f.id, typeof v === "string" ? v.trim() : "");
      if (f.kind === "dropdown" && Array.isArray(v) && v.length) put(f.id, (v as string[]).join(","));
    }
  } else if (opts.body?.trim()) put("body", opts.body);
  const query = params.toString();
  return query ? `${base}?${query}` : base;
}

export function compactCount(n: number): string {
  if (n < 1000) return String(n);
  if (n < 10_000) return `${(n / 1000).toFixed(1).replace(/\.0$/, "")}k`;
  if (n < 1_000_000) return `${Math.round(n / 1000)}k`;
  return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, "")}m`;
}
