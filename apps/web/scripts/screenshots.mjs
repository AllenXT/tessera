// Captures README screenshots from a running, seeded dev stack.
//   pnpm --filter @tessera/api seed && node apps/web/scripts/screenshots.mjs
import { chromium, devices } from "@playwright/test";

const BASE = process.env.BASE_URL ?? "http://localhost:5173";
const OUT = new URL("../../../docs/screenshots/", import.meta.url).pathname;

async function login(page) {
  await page.goto(`${BASE}/login`);
  await page.getByLabel("Username or email").fill("maya.lens");
  await page.getByLabel("Password").fill("tessera-demo");
  await page.getByRole("button", { name: "Log in" }).click();
  await page.waitForURL(`${BASE}/`);
}
const settle = (page) => page.waitForLoadState("networkidle").then(() => page.waitForTimeout(800));

const browser = await chromium.launch();
for (const theme of ["light", "dark"]) {
  const ctx = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    colorScheme: theme,
    deviceScaleFactor: 2,
  });
  const page = await ctx.newPage();
  await login(page);
  await settle(page);
  await page.screenshot({ path: `${OUT}feed-${theme}.png` });
  if (theme === "light") {
    await page.goto(`${BASE}/u/theo.climbs`);
    await settle(page);
    await page.screenshot({ path: `${OUT}profile.png` });
    await page
      .getByRole("link", { name: /Open post/ })
      .last()
      .click();
    await settle(page);
    await page.screenshot({ path: `${OUT}post-modal.png` });
  }
  await ctx.close();
}
const mobile = await browser.newContext({ ...devices["iPhone 15 Pro"], colorScheme: "light" });
const page = await mobile.newPage();
await login(page);
await settle(page);
await page.screenshot({ path: `${OUT}mobile.png` });
await browser.close();
console.log("screenshots written to", OUT);
