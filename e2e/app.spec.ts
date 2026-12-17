import { expect, type Page, test } from "@playwright/test";

async function open(page: Page, hash = "") {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  await page.goto(`/${hash}`);
  await expect(page.locator("#root")).not.toBeEmpty();
  return errors;
}

const rows = (page: Page) => page.locator("[data-list] [data-row-id]");

async function openList(page: Page, hash = "") {
  const errors = await open(page, hash);
  await expect(rows(page).first()).toBeVisible();
  return errors;
}

test("inbox renders and keyboard triage sweeps with undo", async ({ page }) => {
  const errors = await open(page, "#/inbox?lens=inbox");
  await expect(page.getByRole("heading", { name: "Unread" })).toBeVisible();
  await expect(rows(page).first()).toBeVisible();
  await page.keyboard.press("j");
  const first = await rows(page).first().getAttribute("data-row-id");
  await expect(page.locator("article").getByRole("toolbar", { name: "Item actions" })).toBeVisible();
  await page.keyboard.press("e");
  await expect(page.locator(`[data-row-id="${first}"]`)).toHaveCount(0);
  await expect(page.getByRole("status").filter({ hasText: "Swept" })).toBeVisible();
  await page.keyboard.press("u");
  await expect(page.locator(`[data-row-id="${first}"]`)).toHaveCount(1);
  expect(errors).toEqual([]);
});

test("filter bar highlights tokens and narrows the list", async ({ page }) => {
  await open(page);
  const input = page.locator("[data-filter-input]");
  await input.click();
  await input.fill("repo:zcore-labs/anti-toolkit");
  await input.press("Enter");
  await expect(page).toHaveURL(/q=repo/);
  for (const row of await page.locator("[data-list] [data-row-id]").all())
    expect(await row.getAttribute("aria-label")).toContain("anti-toolkit");
});

test("labels picker adds a label on close", async ({ page }) => {
  await openList(page, "#/inbox?lens=inbox");
  await page.keyboard.press("j");
  await page.keyboard.press("l");
  const picker = page.getByRole("dialog", { name: "Labels" });
  await expect(picker).toBeVisible();
  await picker.getByPlaceholder("Filter or create labels").fill("p1");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Escape");
  await expect(page.locator("article header").getByText("p1", { exact: true })).toBeVisible();
});

test("quote reply prefills the composer and posts", async ({ page }) => {
  await openList(page);
  await page.keyboard.press("j");
  await page.keyboard.press("r");
  const box = page.getByRole("textbox", { name: "Comment" });
  await expect(box).toBeFocused();
  await box.fill("Thanks, looking into it.");
  await page.keyboard.press("Control+Enter");
  await expect(page.getByText("Thanks, looking into it.").first()).toBeVisible();
});

test("sweep session moves through cards", async ({ page }) => {
  const errors = await open(page, "#/session");
  await expect(page.getByText(/^1 of \d+/)).toBeVisible();
  await page.keyboard.press("e");
  await expect(page.getByText(/^2 of \d+/)).toBeVisible();
  await page.keyboard.press("j");
  await expect(page.getByText(/^3 of \d+/)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page).toHaveURL(/#\/inbox/);
  expect(errors).toEqual([]);
});

test("palette finds commands and runs them", async ({ page }) => {
  await open(page);
  await page.keyboard.press("Control+k");
  await page.keyboard.type(">overview");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/#\/overview/);
  await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();
});

test("every section renders without errors", async ({ page }) => {
  const errors = await open(page);
  for (const [hash, heading] of [
    ["#/pulls", "Review requested"],
    ["#/board", "Triage"],
    ["#/plan?tab=today", "Plan"],
    ["#/plan?tab=calendar", "Plan"],
    ["#/settings?tab=planning", "Planning"],
    ["#/overview", "Overview"],
    ["#/activity", "Activity"],
    ["#/repos", "Repositories"],
    ["#/settings?tab=rules", "Settings"],
  ] as const) {
    await page.goto(`/${hash}`);
    await expect(page.getByRole("heading", { name: heading }).first()).toBeVisible();
  }
  expect(errors).toEqual([]);
});

test("onboarding sets up browser sign-in with your own OAuth App", async ({ page }) => {
  test.setTimeout(60_000);
  await open(page, "?fresh#/onboarding");
  await page.getByRole("button", { name: "Connect GitHub" }).click();
  await page.getByRole("radio", { name: "Browser" }).click();
  await expect(page.getByRole("button", { name: "Open the form on github.com" })).toBeVisible();
  const field = page.getByLabel("Client ID");
  await field.fill("0123456789abcdef0123456789abcdef01234567");
  await page.getByRole("button", { name: "Save and sign in" }).click();
  await expect(page.getByText(/That's a client secret/)).toBeVisible();
  await field.fill("Ov23liAbCdEfGhIjKlMn");
  await page.getByRole("button", { name: "Save and sign in" }).click();
  await expect(page.getByText("WDJB-MJHT")).toBeVisible();
  await expect(page.getByRole("heading", { name: /Sweeping GitHub|Your inbox is ready/ })).toBeVisible({
    timeout: 20_000,
  });
});

test("rule editor shows a live dry run", async ({ page }) => {
  await open(page, "#/settings?tab=rules");
  await page.getByRole("button", { name: "New rule" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByPlaceholder("Sweep dependency bumps").fill("Bots");
  await dialog.locator("input.mono, .mono input").first().fill("author:renovate[bot]");
  await expect(dialog.getByText(/Right now it would match/)).toBeVisible();
});

test("popovers open next to their trigger and sub-issues can be added", async ({ page }) => {
  const errors = await open(page, "#/inbox?lens=all&q=is%3Aall");
  const id = await page.evaluate(async () => {
    const { commands } = await import("/src/data/ipc.ts");
    const p = await commands.itemsQuery({ scope: "issues", lens: "all", q: "is:all" }, 0, 600);
    return p.items.find((i) => i.subIssues)?.id ?? null;
  });
  expect(id).not.toBeNull();
  await page.goto(`/#/inbox?lens=all&q=is%3Aall&item=${id}`);
  const section = page.getByRole("region", { name: "Sub-issues" });
  await expect(section.locator("li").first()).toBeVisible();
  const before = await section.locator("li").count();
  const trigger = page.getByRole("button", { name: "Add sub-issue" });
  await trigger.click();
  const panel = page.getByRole("dialog").filter({ has: page.getByRole("combobox") });
  await expect(panel).toBeVisible();
  await page.waitForTimeout(400);
  const t = await trigger.boundingBox();
  const p = await panel.boundingBox();
  expect(t && p && Math.abs(p.y - (t.y + t.height)) < 24).toBe(true);
  await page.keyboard.press("Enter");
  await expect(section.locator("li")).toHaveCount(before + 1);
  expect(errors).toEqual([]);
});

test("issue type picker sets a type with T", async ({ page }) => {
  const errors = await open(page, "#/inbox?lens=all&q=is%3Aissue%20owner%3Azcore-labs");
  await expect(rows(page).first()).toBeVisible();
  await page.keyboard.press("j");
  await expect(page.locator("article").getByRole("toolbar", { name: "Item actions" })).toBeVisible();
  await page.keyboard.press("t");
  const picker = page.getByRole("dialog").filter({ has: page.getByPlaceholder("Pick an issue type") });
  await expect(picker.getByRole("option", { name: /Feature/ })).toBeVisible();
  await picker.getByRole("option", { name: /Feature/ }).click();
  await expect(page.locator("article").getByRole("button", { name: "Issue type" })).toContainText("Feature");
  await expect(page.getByRole("status").filter({ hasText: "Set to Feature" })).toBeVisible();
  expect(errors).toEqual([]);
});

test("board cards drag to another column", async ({ page }) => {
  const errors = await open(page, "#/board");
  const columns = page.locator("[data-column]");
  await expect(columns.nth(1)).toBeVisible();
  const card = columns.first().locator("[data-card]").first();
  await expect(card).toBeVisible();
  const id = await card.getAttribute("data-card");
  const target = columns.nth(1);
  const targetKey = await target.getAttribute("data-column");
  const from = await card.boundingBox();
  const to = await target.boundingBox();
  if (!from || !to) throw new Error("no layout");
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x + from.width / 2 + 20, from.y + from.height / 2 + 10, { steps: 4 });
  await page.mouse.move(to.x + to.width / 2, to.y + 120, { steps: 12 });
  await page.mouse.up();
  await expect(page.locator(`[data-column="${targetKey}"] [data-card="${id}"]`)).toHaveCount(1);
  expect(errors).toEqual([]);
});

test("the tour walks every stop and is remembered", async ({ page }) => {
  const errors = await open(page, "#/inbox");
  await expect(rows(page).first()).toBeVisible();
  await page.keyboard.press("Control+k");
  await page.keyboard.type("Take the tour");
  await page.keyboard.press("Enter");
  const card = page.locator("[data-tour-overlay] [role=dialog]");
  await expect(card.getByRole("heading", { name: "A quick look around" })).toBeVisible();
  const seen: string[] = [];
  for (let i = 0; i < 20; i++) {
    const title = await card.getByRole("heading").textContent();
    seen.push(title ?? "");
    if (title === "That's everything") break;
    await page.keyboard.press("ArrowRight");
    await expect(card.getByRole("heading")).not.toHaveText(title ?? "");
  }
  expect(seen).toContain("Sweep means read");
  expect(seen.at(-1)).toBe("That's everything");
  await page.keyboard.press("e");
  await expect(card).toBeVisible();
  await card.getByRole("button", { name: "Start sweeping" }).click();
  await expect(page.locator("[data-tour-overlay]")).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem("zis-hints"))).toContain('"tour":true');
  expect(errors).toEqual([]);
});

const tomorrow = () => {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

test("plan picker plans by keyboard and the queue keeps a repo's issues together", async ({ page }) => {
  const errors = await open(page, "#/plan?tab=queue");
  const groups = page.locator("[data-list] section[aria-label]");
  await expect(groups.first()).toBeVisible();
  for (const g of (await groups.all()).slice(0, 4)) {
    const title = (await g.getAttribute("aria-label")) ?? "";
    for (const row of await g.locator("[data-row-id]").all())
      expect(await row.getAttribute("aria-label")).toContain(title);
  }
  await page.keyboard.press("j");
  await page.keyboard.press("p");
  const picker = page.getByRole("dialog", { name: "Plan for" });
  await expect(picker).toBeVisible();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("status").filter({ hasText: "Planned for tomorrow" })).toBeVisible();
  await expect(page.locator("article").getByRole("button", { name: "Plan" })).toContainText("Tomorrow");
  await page.keyboard.press("u");
  await expect(page.locator("article").getByRole("button", { name: "Plan" })).not.toContainText("Tomorrow");
  expect(errors).toEqual([]);
});

test("calendar drag plans an issue and auto-plan fills the week", async ({ page }) => {
  const errors = await open(page, "#/plan?tab=calendar");
  const card = page.locator("[data-drop=tray] [data-card]").first();
  await expect(card).toBeVisible();
  const title = (await card.textContent()) ?? "";
  const target = page.locator(`[data-drop="${tomorrow()}"]`);
  if (!(await target.count())) await page.getByRole("button", { name: "Next week" }).click();
  await expect(target).toBeVisible();
  await card.hover();
  const a = await card.boundingBox();
  const b = await target.boundingBox();
  if (!a || !b) throw new Error("no boxes");
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width / 2, b.y + 120, { steps: 14 });
  await page.mouse.up();
  await expect(target.locator("[data-card]").filter({ hasText: title.slice(-24) })).toHaveCount(1);

  await page.getByRole("button", { name: "Auto-plan", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Auto-plan" });
  const apply = dialog.getByRole("button", { name: /^Plan \d+ issues?$/ });
  await expect(apply).toBeEnabled();
  await apply.click();
  await expect(page.getByRole("status").filter({ hasText: /Planned \d+ issues/ })).toBeVisible();
  expect(errors).toEqual([]);
});

test("private notes save, render and are searchable", async ({ page }) => {
  const errors = await open(page, "#/plan?tab=queue");
  await expect(page.locator("[data-plan-row]").first()).toBeVisible();
  await page.keyboard.press("j");
  await page.keyboard.press("Shift+N");
  const box = page.getByRole("textbox", { name: "Your note" });
  await expect(box).toBeFocused();
  await box.type("Ask about the **zebrafish** flag");
  await page.keyboard.press("Escape");
  const card = page.getByRole("region", { name: "Your note" });
  await expect(card.locator("strong")).toHaveText("zebrafish");
  await page.evaluate(() => {
    location.hash = "#/inbox?lens=all&q=has%3Anote%20zebrafish";
  });
  await expect(rows(page)).toHaveCount(1);
  expect(errors).toEqual([]);
});

test("open issues is the first list and groups each repo's issues", async ({ page }) => {
  const errors = await open(page);
  await expect(page.getByRole("heading", { name: "Open issues" })).toBeVisible();
  const sidebar = page.getByRole("complementary", { name: "Inbox lists" });
  await expect(sidebar.getByRole("button").first()).toContainText("Open issues");
  const group = page.locator("[data-list] section[aria-label]").first();
  await expect(group).toBeVisible();
  const repo = (await group.getAttribute("aria-label")) ?? "";
  for (const row of await group.locator("[data-row-id]").all()) {
    expect(await row.getAttribute("aria-label")).toContain(repo);
    expect(await row.locator(".mono").first().textContent()).toMatch(/^#\d+$/);
  }
  await page.keyboard.press("j");
  await expect(page.locator("article").getByRole("toolbar", { name: "Item actions" })).toBeVisible();
  expect(errors).toEqual([]);
});

test("sidebar lists can be hidden and reordered", async ({ page }) => {
  const errors = await open(page, "#/settings?tab=lists");
  await page.getByRole("switch", { name: "Show Open issues" }).click();
  await page.getByRole("button", { name: "Move Planned today down" }).click();
  await page.locator('[data-action="nav.inbox"]').click();
  await expect(page.getByRole("heading", { name: "Unread" })).toBeVisible();
  const names = await page
    .getByRole("complementary", { name: "Inbox lists" })
    .locator("> div")
    .first()
    .getByRole("button")
    .allTextContents();
  const labels = names.map((n) => n.replace(/\d+/g, "").trim());
  expect(labels.slice(0, 3)).toEqual(["Unread", "Needs reply", "Planned today"]);
  expect(labels).not.toContain("Open issues");
  expect(errors).toEqual([]);
});

test("calendar issues panel shows closed issues and plans from a card", async ({ page }) => {
  const errors = await open(page, "#/plan?tab=calendar");
  const panel = page.getByRole("region", { name: "Issues" });
  await panel
    .getByRole("radiogroup", { name: "Which issues" })
    .getByRole("radio", { name: "Closed" })
    .click();
  const card = panel.locator("[data-card]").first();
  await expect(card.locator(".line-through")).toBeVisible();
  await card.hover();
  await card.getByRole("button", { name: /for a day$/ }).click();
  const picker = page.getByRole("dialog", { name: "Plan for" });
  await expect(picker).toBeVisible();
  await picker.getByRole("option", { name: /Tomorrow/ }).click();
  await expect(page.getByRole("status").filter({ hasText: "Planned for tomorrow" })).toBeVisible();
  await expect(page).not.toHaveURL(/item=/);
  expect(errors).toEqual([]);
});

test("reset everything returns to the welcome screen", async ({ page }) => {
  const errors = await open(page, "#/settings?tab=data");
  await page.getByRole("button", { name: "Reset everything" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Reset everything" }).click();
  await expect(
    page.getByRole("heading", { name: "Every issue and pull request, in one inbox." }),
  ).toBeVisible();
  expect(await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("zis-")))).toEqual(
    [],
  );
  expect(errors).toEqual([]);
});

test("appearance changes the theme, focus marker, zoom and repository names", async ({ page }) => {
  const errors = await open(page, "#/settings?tab=appearance");
  const root = page.locator("html");
  await page.getByRole("radiogroup", { name: "Theme" }).getByRole("radio", { name: "Dusk" }).click();
  await expect(root).toHaveAttribute("data-theme", "dusk");
  await page
    .getByRole("radiogroup", { name: "Signal color" })
    .getByRole("radio", { name: "Mercury" })
    .click();
  await expect(root).toHaveAttribute("data-signal", "mercury");
  await page
    .getByRole("radiogroup", { name: "Focus marker" })
    .getByRole("radio", { name: "Brackets" })
    .click();
  await expect(root).toHaveAttribute("data-focus", "brackets");
  await page.keyboard.press("Control+=");
  await expect(
    page.getByRole("radiogroup", { name: "Zoom" }).getByRole("radio", { name: "110%" }),
  ).toBeChecked();
  await page.keyboard.press("Control+0");
  await expect(
    page.getByRole("radiogroup", { name: "Zoom" }).getByRole("radio", { name: "100%" }),
  ).toBeChecked();
  await page.getByRole("switch", { name: "Show repository owners" }).click();
  await page.evaluate(() => {
    window.location.hash = "#/inbox?lens=inbox";
  });
  const ref = page.locator("[data-list] [data-row-id] .mono").first();
  await expect(ref).toBeVisible();
  expect(await ref.textContent()).not.toContain("/");
  expect(errors).toEqual([]);
});

test("the reaction picker opens next to its button", async ({ page }) => {
  const errors = await openList(page, "#/inbox?lens=inbox");
  await page.keyboard.press("j");
  const button = page.locator("article").getByRole("button", { name: "Add a reaction" }).first();
  await button.click();
  const picker = page.getByRole("dialog").filter({ has: page.getByRole("button", { name: "Thumbs up" }) });
  await expect(picker).toBeVisible();
  const b = (await button.boundingBox())!;
  const p = (await picker.boundingBox())!;
  expect(Math.abs(p.x - b.x)).toBeLessThan(40);
  expect(Math.abs(p.y + p.height - b.y)).toBeLessThan(40);
  expect(errors).toEqual([]);
});

test("settings use the app's own controls, not the system's", async ({ page }) => {
  const errors = await open(page, "#/settings?tab=planning");
  const native = page.locator('select, input[type="time"], input[type="number"], input[type="checkbox"]');
  await expect(page.getByRole("button", { name: /^Summary time/ })).toBeVisible();
  expect(await native.count()).toBe(0);
  await page.getByRole("button", { name: "Summary time: 09:00" }).click();
  await page.getByRole("listbox", { name: "Hour" }).getByRole("option", { name: "07" }).click();
  await expect(page.getByRole("button", { name: "Summary time: 07:00" })).toBeVisible();
  await page.keyboard.press("Escape");
  await page.evaluate(() => {
    window.location.hash = "#/settings?tab=rules";
  });
  await page.getByRole("button", { name: "New rule" }).click();
  await page.getByRole("button", { name: /^Action: / }).click();
  await page.getByRole("option", { name: "Snooze" }).click();
  await expect(page.getByRole("button", { name: "Action: Snooze" })).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Hours" })).toBeVisible();
  expect(await native.count()).toBe(0);
  expect(errors).toEqual([]);
});

test("a new issue can go to any repository on GitHub, with its template and a duplicate check", async ({
  page,
}) => {
  const errors = await openList(page, "#/inbox?lens=created");
  await page.keyboard.press("n");
  const dialog = page.getByRole("dialog", { name: "New issue" });
  await dialog.locator("[data-repo-picker]").click();
  await page.keyboard.type("orchard-dev/pressure");
  await expect(page.getByRole("option", { name: /orchard-dev\/pressure/ })).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(dialog.getByText("GitHub adds this template's labels (bug)")).toBeVisible();
  await expect(dialog.getByRole("radio", { name: "Bug report" })).toHaveAttribute("aria-checked", "true");
  const title = dialog.getByRole("textbox", { name: "Title" });
  await expect(title).toHaveValue("[Bug]: ");
  await title.fill("[Bug]: crash when the connection closes");
  const similar = dialog.getByRole("region", { name: "Similar issues" });
  await expect(similar.getByText("#812")).toBeVisible();
  await similar
    .getByRole("listitem")
    .filter({ hasText: "#812" })
    .getByRole("button", { name: "Follow" })
    .click();
  await expect(similar.getByRole("listitem").filter({ hasText: "#812" })).toContainText("Following");
  await dialog.getByRole("button", { name: /Open issue/ }).click();
  await expect(page.getByRole("alert").filter({ hasText: "A few answers are missing" })).toBeVisible();
  await expect(dialog.getByText("Required").first()).toBeVisible();
  await dialog.locator('[data-form-field="version"]').fill("2.4.1");
  await dialog
    .locator('[data-form-field="what"]')
    .fill("The run stops with a panic when the server hangs up.");
  await dialog.getByRole("button", { name: "Linux" }).click();
  await dialog.getByRole("checkbox", { name: "I searched the open issues" }).click();
  await dialog.getByRole("button", { name: /Open issue/ }).click();
  await expect(page.getByRole("status").filter({ hasText: "Issue opened" })).toBeVisible();
  await expect(dialog).toHaveCount(0);
  await expect(page).toHaveURL(/lens=created/);
  const created = page.getByRole("article", { name: "[Bug]: crash when the connection closes" });
  await expect(created).toBeVisible();
  await expect(created.locator("header").getByText("bug", { exact: true })).toBeVisible();
  await page.goto("/#/repos");
  await page.getByPlaceholder("Find a repository").fill("pressure");
  const row = page.locator(".group\\/r").filter({ hasText: "orchard-dev/" });
  await expect(row.locator("[data-scope]")).toHaveAttribute("data-scope", "mine");
  await expect(row).toContainText("You take part here");
  expect(errors).toEqual([]);
});

test("repositories you don't maintain keep only your threads until you ask for everything", async ({
  page,
}) => {
  const errors = await open(page, "#/repos");
  await page.getByPlaceholder("Find a repository").fill("shader-park");
  const row = page.locator(".group\\/r").filter({ hasText: "lumen-tools/shader-park" });
  await expect(row.locator("[data-scope]")).toHaveAttribute("data-scope", "mine");
  const issues = async () => Number((await row.locator(".counter").first().textContent())?.trim());
  const before = await issues();
  await row.locator("[data-scope]").click();
  await page.getByRole("option", { name: /^Everything/ }).click();
  await expect(row.locator("[data-scope]")).toHaveAttribute("data-scope", "all");
  await expect.poll(issues).toBeGreaterThan(before);
  await page.goto("/#/settings?tab=sweeping");
  await expect(page.getByRole("radio", { name: "Your threads" })).toHaveAttribute("aria-checked", "true");
  expect(errors).toEqual([]);
});

test("any issue can be followed by link and dropped again", async ({ page }) => {
  const errors = await open(page);
  await page.keyboard.press("Control+k");
  await page.keyboard.type(">follow an issue");
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog", { name: "Follow an issue" });
  await dialog.getByRole("textbox", { name: "Link" }).fill("nimbus-labs/skyline#9999");
  await dialog.getByRole("button", { name: "Follow" }).click();
  await expect(dialog.getByText("was not found")).toBeVisible();
  await dialog
    .getByRole("textbox", { name: "Link" })
    .fill("https://github.com/nimbus-labs/skyline/issues/2210");
  await dialog.getByRole("button", { name: "Follow" }).click();
  await expect(dialog).toHaveCount(0);
  const article = page.getByRole("article", { name: "Windows lose focus after waking from sleep" });
  await expect(article).toBeVisible();
  await article.getByRole("button", { name: "More" }).click();
  await page.getByRole("option", { name: "Stop following" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Stopped following" })).toBeVisible();
  await expect(page.locator("[data-list]")).not.toContainText("Windows lose focus after waking from sleep");
  expect(errors).toEqual([]);
});

test("your turn counts your own issues once someone else answers", async ({ page }) => {
  await openList(page, "#/inbox?lens=created");
  const chip = page.getByRole("group", { name: "Quick filters" }).getByRole("button", { name: /Your turn/ });
  await expect(chip).not.toContainText(/\b0\b/);
  await chip.click();
  await expect(page).toHaveURL(/needs-reply/);
  const first = rows(page).first();
  await expect(first).toBeVisible();
  await expect(first).toContainText("Your turn");
});

test("a closed new issue comes back as a draft until it's discarded", async ({ page }) => {
  const errors = await openList(page, "#/inbox?lens=created");
  await page.keyboard.press("n");
  let dialog = page.getByRole("dialog", { name: "New issue" });
  await dialog.locator("[data-repo-picker]").click();
  await page.keyboard.type("paperkite/inkwell");
  await expect(page.getByRole("option", { name: /paperkite\/inkwell/ })).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(dialog.getByRole("textbox", { name: "Description" })).toHaveValue(/Steps to reproduce/);
  await dialog.getByRole("textbox", { name: "Title" }).fill("Preview pane flickers on resize");
  await page.waitForTimeout(450);
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await page.keyboard.press("n");
  dialog = page.getByRole("dialog", { name: "New issue" });
  await expect(dialog.locator("[data-repo-picker]")).toContainText("paperkite/inkwell");
  await expect(dialog.getByRole("textbox", { name: "Title" })).toHaveValue("Preview pane flickers on resize");
  await dialog.getByRole("button", { name: "Discard draft" }).click();
  await expect(dialog.getByRole("textbox", { name: "Title" })).toHaveValue("");
  await expect(dialog.getByRole("button", { name: "Discard draft" })).toHaveCount(0);
  expect(errors).toEqual([]);
});

const png = (name: string) => ({
  name,
  mimeType: "image/png",
  buffer: Buffer.from("iVBORw0KGgo=", "base64"),
});

const inRepo = (repo: string, more = "") =>
  `#/inbox?lens=all&scope=issues&q=${encodeURIComponent(`repo:${repo} is:open ${more}`.trim())}`;

async function watchOpened(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as { opened: string[]; copied: string[] };
    w.opened = [];
    w.copied = [];
    window.open = (url) => {
      w.opened.push(String(url));
      return null;
    };
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: async (t: string) => void w.copied.push(t) },
    });
  });
  return () =>
    page.evaluate(() => {
      const w = window as unknown as { opened: string[]; copied: string[] };
      return { opened: w.opened, copied: w.copied };
    });
}

async function drop(page: Page, selector: string, name: string, type: string) {
  const data = await page.evaluateHandle(
    ([n, t]) => {
      const d = new DataTransfer();
      d.items.add(new File([new Uint8Array([1, 2, 3])], n!, { type: t! }));
      return d;
    },
    [name, type],
  );
  await page.dispatchEvent(selector, "dragover", { dataTransfer: data });
  await page.dispatchEvent(selector, "drop", { dataTransfer: data });
}

test("images go up where you can write", async ({ page }) => {
  const errors = await openList(page, inRepo("zcore-labs/anti-toolkit"));
  await page.keyboard.press("j");
  await page.keyboard.press("r");
  const box = page.getByRole("textbox", { name: "Comment" });
  await box.fill("It looks like this:");
  await page.locator("article [data-attach-input]").setInputFiles([png("login error.png"), png("menu.png")]);
  await expect(box).toHaveValue(/Uploading login error\.png/);
  await expect(page.getByRole("button", { name: /^Comment/ }).last()).toBeDisabled();
  await expect(box).toHaveValue(
    /^It looks like this:\n!\[login error\]\(https:\/\/github\.com\/user-attachments\/assets\/\S+\)\n!\[menu\]\(https:\S+\)\n$/,
  );
  await expect(page.getByRole("button", { name: /^Comment/ }).last()).toBeEnabled();
  await drop(page, 'textarea[aria-label="Comment"]', "clip.mp4", "video/mp4");
  await expect(box).toHaveValue(/\n\nhttps:\/\/github\.com\/user-attachments\/assets\/\S+\n\n$/);

  const before = await box.inputValue();
  await page.locator("article [data-attach-input]").setInputFiles(png("broken.png"));
  await expect(
    page.getByRole("alert").filter({ hasText: "Couldn't upload broken.png" }).first(),
  ).toBeVisible();
  await expect(box).not.toHaveValue(/broken|Uploading/);
  expect((await box.inputValue()).trimEnd()).toBe(before.trimEnd());

  await drop(page, 'textarea[aria-label="Comment"]', "log.txt", "text/plain");
  await expect(page.getByRole("note")).toContainText("log.txt isn't an image or a video");
  await page.getByRole("note").getByRole("button", { name: "Dismiss" }).click();
  await expect(page.getByRole("note")).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("an upload finishes even if you look at another issue meanwhile", async ({ page }) => {
  await openList(page, inRepo("zcore-labs/anti-toolkit"));
  await page.keyboard.press("j");
  await page.keyboard.press("r");
  const box = page.getByRole("textbox", { name: "Comment" });
  await box.fill("See");
  await page.locator("article [data-attach-input]").setInputFiles(png("shot.png"));
  await expect(box).toHaveValue(/Uploading/);
  const first = page.url();
  await page.keyboard.press("Escape");
  await page.keyboard.press("j");
  await expect(page).not.toHaveURL(first);
  await page.waitForTimeout(700);
  await page.keyboard.press("k");
  await expect(page).toHaveURL(first);
  await expect(box).toHaveValue(/^See\n!\[shot\]\(https:\/\/github\.com\/user-attachments/);
});

test("images for someone else's repository finish on GitHub", async ({ page }) => {
  const seen = await watchOpened(page);
  const errors = await openList(page, inRepo("lumen-tools/shader-park"));
  await page.keyboard.press("j");
  await page.keyboard.press("r");
  const box = page.getByRole("textbox", { name: "Comment" });
  await box.fill("Happens here too");
  await page.locator("article").getByRole("button", { name: "Add images or videos" }).click();
  const note = page.getByRole("note");
  await expect(note).toContainText("you don't have it in lumen-tools/shader-park");
  await note.getByRole("button", { name: "Finish on GitHub" }).click();
  await expect(note).toHaveCount(0);
  const { opened, copied } = await seen();
  expect(opened[0]).toContain("github.com/lumen-tools/shader-park/issues/");
  expect(copied).toEqual(["Happens here too"]);
  await expect(box).toHaveValue("Happens here too");
  expect(errors).toEqual([]);
});

test("screenshots go into a new issue and its preview", async ({ page }) => {
  await openList(page, inRepo("zcore-labs/anti-toolkit"));
  await page.keyboard.press("j");
  await page.keyboard.press("n");
  const dialog = page.getByRole("dialog", { name: "New issue" });
  await expect(dialog.locator("[data-repo-picker]")).toContainText("zcore-labs/anti-toolkit");
  await dialog.getByRole("textbox", { name: "Title" }).fill("Settings overlap the sidebar");
  await dialog.locator("[data-attach-input]").setInputFiles(png("overlap.png"));
  await expect(dialog.getByRole("button", { name: /Open issue/ })).toBeDisabled();
  await expect(dialog.getByRole("textbox", { name: "Description" })).toHaveValue(
    /!\[overlap\]\(https:\/\/github\.com\/user-attachments/,
  );
  await expect(dialog.getByRole("button", { name: /Open issue/ })).toBeEnabled();
});

test("labels stay with the maintainers in someone else's repository", async ({ page }) => {
  const errors = await openList(page, inRepo("lumen-tools/shader-park", "-author:@me"));
  await page.keyboard.press("j");
  const bar = page.getByRole("toolbar", { name: "Item actions" });
  await expect(bar.getByRole("button", { name: "Snooze" })).toBeVisible();
  for (const name of ["Labels", "Assignees", /^Close/])
    await expect(bar.getByRole("button", { name })).toHaveCount(0);
  await expect(page.locator("article header").getByRole("button", { name: "Labels" })).toHaveCount(0);
  await page.keyboard.press("l");
  await expect(page.getByRole("status").filter({ hasText: "Only maintainers can set labels" })).toBeVisible();
  await expect(page.getByRole("dialog", { name: "Labels" })).toHaveCount(0);
  await page.keyboard.press("r");
  const box = page.getByRole("textbox", { name: "Comment" });
  await box.fill("Same here");
  await expect(page.locator("article").getByRole("button", { name: /Comment and close/ })).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("you can still close what you opened elsewhere", async ({ page }) => {
  await openList(page, inRepo("lumen-tools/shader-park", "author:@me"));
  await page.keyboard.press("j");
  const bar = page.getByRole("toolbar", { name: "Item actions" });
  await expect(bar.getByRole("button", { name: /^Close/ })).toBeVisible();
  await expect(bar.getByRole("button", { name: "Labels" })).toHaveCount(0);
});

test("labeling a mixed selection skips what you can't change", async ({ page }) => {
  await openList(
    page,
    `#/inbox?lens=all&scope=issues&q=${encodeURIComponent("repo:lumen-tools/shader-park,zcore-labs/anti-toolkit is:open sort:repo")}`,
  );
  const list = page.locator("[data-list]");
  await list
    .locator('[data-row-id][aria-label*="shader-park"]')
    .first()
    .click({ modifiers: ["Control"] });
  const bulk = page.getByRole("toolbar", { name: "Bulk actions" });
  await expect(bulk.getByRole("button", { name: "Labels" })).toBeDisabled();
  for (let i = 0; i < 40; i++) {
    if (await list.locator('[data-row-id][aria-label*="anti-toolkit"]').count()) break;
    await list.hover();
    await page.mouse.wheel(0, 400);
  }
  await list
    .locator('[data-row-id][aria-label*="anti-toolkit"]')
    .first()
    .click({ modifiers: ["Control"] });
  await expect(bulk.getByRole("button", { name: "Labels" })).toBeEnabled();
  await bulk.getByRole("button", { name: "Labels" }).click();
  await expect(page.getByRole("dialog", { name: "Labels" })).toContainText("Skips 1 item");
});

test("a rejected token can be renewed in place", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/?signedout#/settings?tab=accounts");
  const row = page.getByRole("listitem").filter({ hasText: "git.harbor.internal" }).first();
  await expect(row).toContainText("GitHub rejected the token");
  await row.getByRole("button", { name: "Sign in again" }).click();
  const dialog = page.getByRole("dialog", { name: /Sign in again as/ });
  await expect(dialog.getByRole("radio", { name: "Token" })).toHaveAttribute("aria-checked", "true");
  await expect(dialog.getByRole("button", { name: "GitHub Enterprise?" })).toHaveCount(0);
  await dialog.getByRole("textbox", { name: "Personal access token" }).fill("ghp_0123456789abcdefghij");
  await dialog.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(row).not.toContainText("GitHub rejected the token");
  await expect(row.getByRole("button", { name: "Sign in again" })).toHaveCount(0);
  await expect(row).toContainText("API points left");
  expect(errors).toEqual([]);
});

test("a comment GitHub refuses comes back to the reply box", async ({ page }) => {
  await openList(page, inRepo("zcore-labs/anti-toolkit"));
  await page.keyboard.press("j");
  await page.keyboard.press("r");
  const box = page.getByRole("textbox", { name: "Comment" });
  await box.fill("Refused: a long answer I don't want to type twice");
  await page.keyboard.press("Control+Enter");
  await expect(
    page.getByRole("alert").filter({ hasText: "GitHub didn't take your comment" }).first(),
  ).toBeVisible();
  await expect(box).toHaveValue("Refused: a long answer I don't want to type twice");
});

test("the last words typed before switching issues are kept", async ({ page }) => {
  await openList(page, inRepo("zcore-labs/anti-toolkit"));
  await page.keyboard.press("j");
  await page.keyboard.press("r");
  await page.getByRole("textbox", { name: "Comment" }).fill("Half a thought");
  const first = page.url();
  await page.evaluate(() => {
    window.location.hash = window.location.hash.replace(/item=(\d+)/, (_, n) => `item=${Number(n) + 1}`);
  });
  await expect(page).not.toHaveURL(first);
  await page.goBack();
  await expect(page.getByRole("textbox", { name: "Comment" })).toHaveValue("Half a thought");
});

test("after a reply the keys keep moving through the list", async ({ page }) => {
  await openList(page, inRepo("zcore-labs/anti-toolkit"));
  await page.keyboard.press("j");
  const block = page.locator("article article").first();
  await block.hover();
  await block.getByRole("button", { name: "Quote reply" }).click();
  const box = page.getByRole("textbox", { name: "Comment" });
  await expect(box).toBeFocused();
  await expect(box).toHaveValue(/^> /);
  const first = page.url();
  await page.keyboard.press("Escape");
  await page.keyboard.press("j");
  await expect(page).not.toHaveURL(first);
  await page.waitForTimeout(300);
  await expect(box).not.toBeFocused();
  await expect(box).toHaveValue("");
  await page.keyboard.press("k");
  await expect(page).toHaveURL(first);
  await expect(box).toHaveValue(/^> /);
});

const ownerNames = (page: Page) =>
  page.getByRole("complementary", { name: "Inbox lists" }).locator("[data-owner-head]").allInnerTexts();

const repoNames = (page: Page, owner: string) =>
  page.locator(`[data-owner="o:${owner}"] [data-repo]`).allInnerTexts();

async function sortRepos(page: Page, label: string) {
  await page.getByRole("button", { name: "Sort repositories" }).click();
  await page.getByRole("option", { name: new RegExp(`^${label}`) }).click();
}

test("the sidebar sorts repositories by name or activity, and keeps your own order", async ({ page }) => {
  const errors = await openList(page, "#/inbox");
  await sortRepos(page, "A to Z");
  const az = (await ownerNames(page)).map((n) => n.replace(/\d+/g, "").trim());
  expect(az).toEqual([...az].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" })));
  await sortRepos(page, "Recent activity");
  const active = (await ownerNames(page)).map((n) => n.replace(/\d+/g, "").trim());
  expect(active).not.toEqual(az);

  const first = page.locator("[data-owner-head]").first();
  await first.focus();
  await page.keyboard.press("Alt+ArrowDown");
  const moved = (await ownerNames(page)).map((n) => n.replace(/\d+/g, "").trim());
  expect(moved.slice(0, 2)).toEqual([active[1], active[0]]);
  await expect(page.locator("[data-owner-head]").nth(1)).toBeFocused();

  const lists = page.getByRole("complementary", { name: "Inbox lists" });
  await lists.getByRole("button", { name: "Repositories", exact: true }).click();
  await lists.getByRole("button", { name: "Repositories", exact: true }).click();
  const before = await repoNames(page, "lumen-tools");
  expect(before.length).toBeGreaterThan(2);
  const url = page.url();
  const rowsOf = page.locator('[data-owner="o:lumen-tools"] [data-repo]');
  const from = await rowsOf.first().boundingBox();
  const to = await rowsOf.nth(2).boundingBox();
  if (!from || !to) throw new Error("no layout");
  await page.mouse.move(from.x + 40, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x + 40, from.y + from.height / 2 + 10, { steps: 3 });
  await page.mouse.move(from.x + 40, to.y + to.height - 2, { steps: 10 });
  await page.mouse.up();
  await expect.poll(() => repoNames(page, "lumen-tools")).not.toEqual(before);
  const after = await repoNames(page, "lumen-tools");
  expect(after.indexOf(before[0] as string)).toBeGreaterThan(0);
  await page.waitForTimeout(200);
  expect(page.url()).toBe(url);

  await page.reload();
  await expect(page.locator("[data-owner-head]").first()).toBeVisible();
  expect((await ownerNames(page)).map((n) => n.replace(/\d+/g, "").trim())).toEqual(moved);
  expect(await repoNames(page, "lumen-tools")).toEqual(after);
  await page.getByRole("button", { name: "Sort repositories" }).click();
  await expect(page.getByRole("option", { name: /^Your order/ })).toHaveAttribute("aria-selected", "true");
  expect(errors).toEqual([]);
});

test("an issue a maintainer closed can't be reopened by its author", async ({ page }) => {
  const errors = await openList(
    page,
    `#/inbox?lens=all&scope=issues&q=${encodeURIComponent("repo:lumen-tools/shader-park is:closed author:@me")}`,
  );
  await page
    .locator("[data-list] [data-row-id]", { hasText: "Exported shaders lose their alpha channel" })
    .click();
  const bar = page.getByRole("toolbar", { name: "Item actions" });
  await expect(bar.getByRole("button", { name: "Snooze" })).toBeVisible();
  await expect(bar.getByRole("button", { name: /^Reopen/ })).toHaveCount(0);
  await page.getByRole("textbox", { name: "Comment" }).fill("Still happens on 2.1");
  await expect(page.locator("article").getByRole("button", { name: /Comment and reopen/ })).toHaveCount(0);
  await page.getByRole("textbox", { name: "Comment" }).blur();
  await page.keyboard.press("Shift+C");
  await expect(page.getByRole("status").filter({ hasText: "You can't reopen this one" })).toBeVisible();
  expect(errors).toEqual([]);
});

test("the keys still work after clicking an issue in the list", async ({ page }) => {
  await openList(page, inRepo("zcore-labs/anti-toolkit"));
  await rows(page).nth(1).click();
  await expect(page).toHaveURL(/item=/);
  const first = page.url();
  await page.keyboard.press("j");
  await expect(page).not.toHaveURL(first);
  await page.keyboard.press("r");
  await expect(page.getByRole("textbox", { name: "Comment" })).toBeFocused();
});
