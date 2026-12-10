import { describe, expect, it } from "vitest";
import type { FormField, IssueTemplate } from "@/bindings";
import { compactCount, formBody, githubNewIssueUrl, initialValues, missing } from "./form";

const field = (f: Partial<FormField> & Pick<FormField, "kind" | "id">): FormField => ({
  label: f.id,
  description: null,
  placeholder: null,
  value: null,
  render: null,
  required: false,
  multiple: false,
  defaultIndex: null,
  options: [],
  ...f,
});

const bug: IssueTemplate = {
  file: "bug.yml",
  name: "Bug report",
  about: null,
  title: "[Bug]: ",
  labels: ["bug"],
  body: null,
  fields: [
    field({ kind: "markdown", id: "intro", label: "", value: "Thanks!" }),
    field({ kind: "input", id: "version", label: "Version", required: true }),
    field({ kind: "textarea", id: "logs", label: "Logs", render: "shell" }),
    field({
      kind: "dropdown",
      id: "os",
      label: "OS",
      defaultIndex: 1,
      options: [
        { label: "Windows", required: false },
        { label: "Linux", required: false },
      ],
    }),
    field({
      kind: "checkboxes",
      id: "terms",
      label: "Checks",
      options: [
        { label: "I searched", required: true },
        { label: "I can help", required: false },
      ],
    }),
  ],
};

describe("issue forms", () => {
  it("start from the template's defaults", () => {
    expect(initialValues(bug)).toEqual({ version: "", logs: "", os: ["Linux"], terms: [false, false] });
  });

  it("write the body the way GitHub stores form answers", () => {
    const v = { ...initialValues(bug), version: "2.4.1", logs: "panic at main.rs:4", terms: [true, false] };
    expect(formBody(bug, v)).toBe(
      [
        "### Version\n\n2.4.1",
        "### Logs\n\n```shell\npanic at main.rs:4\n```",
        "### OS\n\nLinux",
        "### Checks\n\n- [X] I searched\n- [ ] I can help",
      ].join("\n\n"),
    );
  });

  it("mark empty answers like GitHub does", () => {
    const body = formBody(bug, { ...initialValues(bug), os: [] });
    expect(body).toContain("### Version\n\n_No response_");
    expect(body).toContain("### OS\n\n_No response_");
    expect(body).not.toContain("Thanks!");
  });

  it("list required answers that are still missing", () => {
    expect(missing(bug, initialValues(bug))).toEqual(["version", "terms"]);
    expect(missing(bug, { ...initialValues(bug), version: "1", terms: [true, false] })).toEqual([]);
  });
});

describe("finishing on GitHub", () => {
  it("carries the title and body over", () => {
    const url = new URL(
      githubNewIssueUrl({ host: "github.com", fullName: "acme/zbot", title: " Crash ", body: "Steps" }),
    );
    expect(url.pathname).toBe("/acme/zbot/issues/new");
    expect(url.searchParams.get("title")).toBe("Crash");
    expect(url.searchParams.get("body")).toBe("Steps");
  });

  it("fills form fields by their ids", () => {
    const url = new URL(
      githubNewIssueUrl({
        host: "github.com",
        fullName: "acme/zbot",
        title: "",
        template: bug,
        values: { ...initialValues(bug), version: "2.4.1" },
      }),
    );
    expect(url.searchParams.get("template")).toBe("bug.yml");
    expect(url.searchParams.get("version")).toBe("2.4.1");
    expect(url.searchParams.get("os")).toBe("Linux");
    expect(url.searchParams.has("body")).toBe(false);
  });

  it("stays under the length browsers accept", () => {
    const url = githubNewIssueUrl({
      host: "github.com",
      fullName: "a/b",
      title: "t",
      body: "x".repeat(20_000),
    });
    expect(url.length).toBeLessThanOrEqual(7000);
    expect(new URL(url).searchParams.get("body")?.length).toBeGreaterThan(1000);
  });
});

it("shortens star counts", () => {
  expect(compactCount(640)).toBe("640");
  expect(compactCount(3100)).toBe("3.1k");
  expect(compactCount(18_400)).toBe("18k");
  expect(compactCount(2_000_000)).toBe("2m");
});
