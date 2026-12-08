import { test, expect } from '@playwright/test';

/**
 * Smoke: every seat opens, every page renders, a store twin loads with its
 * zones, and a message can be sent from a number. Run against `npm run dev`
 * or a preview build (`?fast` skips the fly-in).
 */
const errors: string[] = [];
test.beforeEach(async ({ page }) => {
  errors.length = 0;
  page.on('pageerror', (e) => errors.push(e.message));
});
test.afterEach(() => expect(errors, errors.join('\n')).toHaveLength(0));

test('map opens for a district leader with the rail and filters', async ({ page }) => {
  await page.goto('/?fast&role=districtLeader');
  await expect(page.getByText('Needs someone now')).toBeVisible();
  await page.getByRole('button', { name: '24-hour' }).click();
  await expect(page.getByText('Clear filters')).toBeVisible();
});

test('each seat lands on its own home', async ({ page }) => {
  for (const [role, text] of [['storeManager', 'This store right now'], ['executive', 'All stores'], ['merchandising', 'All stores']] as const) {
    await page.goto(`/?fast&role=${role}`);
    await expect(page.getByText(text).first()).toBeVisible();
  }
});

test('dashboard shows every section and answers a question', async ({ page }) => {
  await page.goto('/?fast&role=insights');
  for (const h of ['Locked cases', 'Out-of-stocks and inventory', 'Wait times', 'Traffic and time in store', 'Signage compliance', 'Category engagement', 'Assortment resets', 'Store conditions', 'Test versus control', 'By kind of store', 'Around the stores']) await expect(page.getByRole('heading', { name: h })).toBeVisible();
  await page.getByLabel('Ask a question about these stores').fill('worst 10 districts by pharmacy wait');
  await page.keyboard.press('Enter');
  await expect(page.getByText('Send to the owner')).toBeVisible();
});

test('store twin opens a zone with its detail, camera and actions', async ({ page }) => {
  await page.goto('/?fast&store=manhattan-midtown-west&zone=locked&tab=detail');
  await expect(page.getByText('Case by case')).toBeVisible();
  await page.getByRole('tab', { name: 'Actions', exact: true }).click();
  await expect(page.getByText('What would move the number')).toBeVisible();
});

test('a number leads to a person and a sent message', async ({ page }) => {
  await page.goto('/?fast&role=regionDirector&lens=waitRx');
  await expect(page.getByText('Who owns this')).toBeVisible();
  await page.goto('/?fast&store=manhattan-midtown-west&zone=locked&tab=actions');
  await page.getByRole('button', { name: /Imani Ortega/ }).first().click();
  await page.getByRole('button', { name: 'Send message' }).click();
  await expect(page.getByRole('status')).toContainText('sent to');
});

test('resets and tests pages render', async ({ page }) => {
  await page.goto('/?fast&role=merchandising&page=resets');
  await expect(page.getByText('Stores to chase')).toBeVisible();
  await page.goto('/?fast&role=insights&page=experiments');
  await expect(page.getByText('Also watched')).toBeVisible();
  await page.getByRole('button', { name: 'Set up a test' }).click();
  await expect(page.getByText('The match')).toBeVisible();
});
