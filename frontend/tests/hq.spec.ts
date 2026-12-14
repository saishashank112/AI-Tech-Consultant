import { expect, test } from "@playwright/test";

test("desktop overview and mobile navigation show actual service data", async ({
  page,
  request,
}, testInfo) => {
  const header = { "X-HQ-Client": "dashboard" };
  for (const path of [
    "/hq/meta",
    "/hq/knowledge/api/v1/health",
    "/hq/inbox/api/v1/analytics",
    "/hq/meetings/openapi.json",
  ]) {
    expect((await request.get(path, { headers: header })).status(), path).toBe(
      200,
    );
  }
  expect((await request.get("/hq/inbox/api/v1/analytics")).status()).toBe(403);
  expect(
    (
      await request.get("/hq/inbox/api/v1/analytics", {
        headers: { ...header, Origin: "http://example.test" },
      })
    ).status(),
  ).toBe(403);
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: /AI Tech Consultant HQ/ }),
  ).toBeVisible();
  await expect(page.getByText("3 of 3 online")).toBeVisible();
  await page.screenshot({
    path: testInfo.outputPath("desktop.png"),
    fullPage: true,
    animations: "disabled",
  });
  await page.getByRole("button", { name: /Find a page/ }).click();
  await page.getByRole("textbox", { name: "Find a page" }).fill("evalu");
  await page.getByRole("button", { name: "AI Evaluations" }).click();
  await expect(
    page.getByRole("heading", { name: "AI Evaluations" }),
  ).toBeVisible();
  await page
    .getByLabel("Filter evaluation by service")
    .selectOption("Inbox Agent");
  await expect(
    page.getByText("Baseline intent accuracy").first(),
  ).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: /AI Tech Consultant HQ/ }),
  ).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth))
    .toBeLessThanOrEqual(390);
  await page.screenshot({
    path: testInfo.outputPath("mobile.png"),
    fullPage: true,
    animations: "disabled",
  });
  await page.getByRole("button", { name: "Open navigation" }).click();
  await page.getByRole("link", { name: "Settings", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();
  await expect(page.getByText("Server-side credentials")).toBeVisible();
});

test("live Knowledge Brain chat handles citations or escalation", async ({
  page,
}) => {
  await page.goto("/knowledge");
  await page
    .getByRole("button", { name: "Can I host WordPress on my directory?" })
    .click();
  const answer = page.locator(".assistant-answer");
  await expect(answer).toBeVisible({ timeout: 100_000 });
  const citation = answer.locator(".citations button").first();
  if (await citation.count()) {
    await citation.click();
    await expect(page.locator(".article-preview h3")).toBeVisible();
    await expect(
      page.getByRole("link", { name: "Open original article" }),
    ).toHaveAttribute("href", /^https:\/\//);
  } else
    await expect(
      answer.getByText(/Sent for human review|Answer needs review/),
    ).toBeVisible();
});

test("meeting intake and client download guard", async ({ page, request }) => {
  test.skip(
    process.env.HQ_SMOKE_WRITE !== "1",
    "Set HQ_SMOKE_WRITE=1 for isolated writable services.",
  );
  await page.goto("/meetings");
  await page.getByLabel("Meeting title").fill("HQ meeting smoke");
  await page
    .getByLabel("Transcript", { exact: true })
    .fill("Client: We need a members directory. Our budget is $2000.");
  await page.getByLabel("Transcript type").selectOption("simulated");
  await page.getByRole("button", { name: "Save meeting" }).click();
  await expect(
    page.getByRole("heading", { name: "HQ meeting smoke" }),
  ).toBeVisible();
  const id = new URL(page.url()).searchParams.get("id");
  expect(id).toMatch(/^[a-f0-9]{32}$/);
  const guard = await request.get(
    "/hq/meetings/api/v1/meetings/" + id + "/client-proposal",
    { headers: { "X-HQ-Client": "dashboard" } },
  );
  expect(guard.status()).toBe(409);
});

test("inbox approval and replacement persist simulated delivery", async ({
  page,
}) => {
  test.skip(
    process.env.HQ_SMOKE_WRITE !== "1" ||
      !process.env.HQ_APPROVE_EMAIL ||
      !process.env.HQ_REJECT_EMAIL,
    "Set two prepared draft IDs from an isolated inbox.",
  );
  await page.goto("/inbox?id=" + process.env.HQ_APPROVE_EMAIL);
  await page.getByRole("button", { name: "Approve and simulate send" }).click();
  await expect(page.getByText("Simulated delivery")).toBeVisible();
  await expect(
    page.locator(".detail-head").getByText("Approved", { exact: true }),
  ).toBeVisible();
  await page.goto("/inbox?id=" + process.env.HQ_REJECT_EMAIL);
  await page.getByRole("button", { name: "Reject draft", exact: true }).click();
  await page
    .getByRole("textbox", { name: "Reply body" })
    .fill("This replacement was written for the HQ end-to-end test.");
  await page
    .getByRole("button", { name: "Reject draft and simulate send" })
    .click();
  await expect(
    page.getByText("This replacement was written for the HQ end-to-end test."),
  ).toBeVisible();
  await page.getByRole("button", { name: "Human feedback" }).click();
  await expect(
    page.getByRole("heading", { name: "Human feedback", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Automation", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Automatic reply eligibility" }),
  ).toBeVisible();
});

test("proposal review rejects a version, regenerates and approves a release", async ({
  page,
}) => {
  test.skip(
    process.env.HQ_SMOKE_WRITE !== "1" || !process.env.HQ_REVIEW_MEETING,
    "Set a prepared meeting with a draft on an isolated service.",
  );
  await page.goto("/meetings?id=" + process.env.HQ_REVIEW_MEETING);
  await page.getByRole("button", { name: "Proposal", exact: true }).click();
  await page
    .getByRole("button", { name: "Reject proposal", exact: true })
    .click();
  await expect(
    page
      .locator(".meeting-route-content")
      .getByText("Rejected", { exact: true })
      .first(),
  ).toBeVisible();
  await page.getByRole("button", { name: "Regenerate preview" }).click();
  await page
    .getByRole("button", { name: "Approve proposal", exact: true })
    .click();
  const download = page.waitForEvent("download");
  await page
    .getByRole("button", { name: "Download approved proposal" })
    .click();
  expect((await download).suggestedFilename()).toMatch(
    /^approved-proposal-v\d+\.md$/,
  );
});
