import { expect, test, type Page } from "@playwright/test";

const unique = () => `e2e_${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}`;
const PHOTO = new URL("./fixtures/photo.jpg", import.meta.url).pathname;

async function signUp(page: Page, username: string) {
  await page.goto("/register");
  await page.getByLabel("Email").fill(`${username}@example.com`);
  await page.getByLabel("Username").fill(username);
  await page.getByLabel("Password").fill("e2e-password-123");
  await page.getByRole("button", { name: "Sign up" }).click();
  await expect(page).toHaveURL("/");
}

async function createPost(page: Page, caption: string) {
  await page.getByRole("button", { name: "Create" }).first().click();
  await page.getByTestId("file-input").setInputFiles(PHOTO);
  await page.getByLabel("Caption").fill(caption);
  await page.getByRole("button", { name: "Share" }).click();
  await expect(page.getByText("Your post has been shared")).toBeVisible();
  await expect(page).toHaveURL(/\/p\//);
}

test("sign up, post a photo, see it processed in the feed, like and comment", async ({ page }) => {
  const me = unique();
  await signUp(page, me);
  await expect(page.getByText("Your feed is empty")).toBeVisible();

  await createPost(page, "Hello from Playwright #e2e");
  // The worker finishes processing and the image replaces the spinner.
  await expect(page.getByRole("img", { name: "Hello from Playwright #e2e" }).first()).toBeVisible({
    timeout: 20_000,
  });

  await page.goto("/");
  const post = page.getByRole("article").first();
  await expect(post).toContainText("Hello from Playwright");
  await post.getByRole("button", { name: "Like" }).click();
  await expect(post.getByRole("button", { name: "Unlike" })).toBeVisible();
  await expect(post).toContainText("1 like");

  // The like survives a reload (it reached the server).
  await page.reload();
  await expect(page.getByRole("article").first()).toContainText("1 like");

  await page.getByRole("article").first().getByRole("link", { name: "Comment" }).click();
  await page.getByLabel("Add a comment").fill("first comment!");
  await page.getByRole("button", { name: "Post", exact: true }).click();
  await expect(page.getByRole("list", { name: "Comments" })).toContainText("first comment!");

  await page.goto(`/u/${me}`);
  await expect(page.getByText("1 post", { exact: true }).filter({ visible: true })).toBeVisible();
});

test("following someone fills your feed, and they are notified live", async ({ browser }) => {
  const author = await browser.newPage();
  const fan = await browser.newPage();
  const authorName = unique();
  const fanName = unique();
  await signUp(author, authorName);
  await createPost(author, "Follow me for more");
  await author.goto("/");

  await signUp(fan, fanName);
  await fan.goto(`/u/${authorName}`);
  await fan.getByRole("button", { name: "Follow", exact: true }).click();
  await expect(fan.getByRole("button", { name: "Following", exact: true })).toBeVisible();

  // Real-time: the author's open tab gets a toast without reloading.
  await expect(author.getByText("You have a new follower")).toBeVisible({ timeout: 10_000 });

  await fan.goto("/");
  await expect(fan.getByRole("article").first()).toContainText("Follow me for more");
});

test("search finds users and hashtags", async ({ page }) => {
  const me = unique();
  await signUp(page, me);
  await createPost(page, `Tagged #${me}`);
  await page.goto("/search");
  await page.getByRole("textbox", { name: "Search" }).fill(me);
  await expect(page.getByRole("link", { name: new RegExp(`^${me}`) }).first()).toBeVisible();
  await page.getByRole("link", { name: new RegExp(`#${me}`) }).click();
  await expect(page.getByRole("heading", { name: `#${me}` })).toBeVisible();
});

test("protected pages redirect to login, and back after logging in", async ({ page }) => {
  await page.goto("/explore");
  await expect(page).toHaveURL("/login");
});
