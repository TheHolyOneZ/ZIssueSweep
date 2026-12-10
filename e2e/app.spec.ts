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
