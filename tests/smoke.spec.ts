import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';

// Read from the repo root, where `npm test` runs.
const catalog = JSON.parse(readFileSync('src/config/catalog.json', 'utf8')) as { access: { sha256: string } };

/**
 * Smoke: every seat opens, every page renders, a store twin loads with its
 * zones, and a message can be sent from a number. Run against `npm run dev`
 * or a preview build (`?fast` skips the fly-in).
 */
const errors: string[] = [];
test.beforeEach(async ({ page }) => {
  errors.length = 0;
  page.on('pageerror', (e) => errors.push(e.message));
  // Past the access screen, the way a returning visitor is: by the stored hash, not the code.
  await page.addInitScript((hash) => {
    if (!sessionStorage.getItem('gate-test')) localStorage.setItem('sit-access', hash);
  }, catalog.access.sha256);
});
test.afterEach(() => expect(errors, errors.join('\n')).toHaveLength(0));

test('map opens for a district leader with the rail and filters', async ({ page }) => {
  await page.goto('/?fast&role=districtLeader');
  await expect(page.getByText('Needs someone now')).toBeVisible();
  await page.getByRole('button', { name: '24-hour' }).click();
  await expect(page.getByText('Clear filters')).toBeVisible();
});

test('each seat lands on its own home', async ({ page }) => {
  for (const [role, text] of [['storeManager', 'This store right now'], ['executive', 'Whole country'], ['merchandising', 'All stores']] as const) {
    await page.goto(`/?fast&role=${role}`);
    await expect(page.getByText(text).first()).toBeVisible();
  }
});

test('opens on the whole-country map, and a store is one click away', async ({ page }) => {
  await page.goto('/?fast');
  await expect(page.getByRole('button', { name: 'Whole country' })).toBeVisible();
  await page.getByRole('button', { name: 'Zoom in' }).click();
  await page.getByRole('button', { name: /Manhattan/ }).first().click();
  await expect(page.getByText('Needs a hand')).toBeVisible();
});

test('dashboard shows one topic at a time and answers a question', async ({ page }) => {
  await page.goto('/?fast&role=insights');
  const topics = page.getByRole('navigation', { name: 'Topics' });
  for (const [row, heading] of [['Locked cases', 'Locked cases'], ['Out-of-stocks', 'Out-of-stocks and inventory'], ['Wait times', 'Wait times'], ['Traffic', 'Traffic and time in store'], ['Signage', 'Signage compliance'], ['Categories', 'Category engagement'], ['Resets', 'Assortment resets'], ['Store conditions', 'Store conditions'], ['Test vs. control', 'Test versus control'], ['Around the stores', 'Around the stores'], ['By kind of store', 'By kind of store']]) {
    await topics.getByRole('button', { name: new RegExp('^' + row.replace('.', '\\.')) }).click();
    await expect(page.getByRole('heading', { name: heading })).toBeVisible();
  }
  await page.getByLabel('Ask a question about these stores').fill('worst 10 districts by pharmacy wait');
  await page.keyboard.press('Enter');
  const chart = page.locator('section[aria-label$="customisable chart"]');
  await expect(chart.getByRole('heading', { name: 'Worst 10 districts by pharmacy wait' })).toBeVisible();
  await expect(chart.getByRole('listitem')).toHaveCount(10);
  await expect(page.getByText('Send to the owner')).toBeVisible();
});

test('the dashboard chart re-cuts, drills down and filters', async ({ page }) => {
  await page.goto('/?fast&role=executive&page=dashboard&topic=waits');
  const chart = page.locator('section[aria-label$="customisable chart"]');
  await expect(chart.getByRole('heading', { name: 'Pharmacy wait' })).toBeVisible();
  await expect(chart.getByRole('listitem')).toHaveCount(6);
  await chart.getByRole('tab', { name: 'Trend' }).click();
  await chart.getByRole('tab', { name: 'Compare' }).click();
  await chart.getByRole('listitem', { name: /^Northeast:/ }).click();
  await expect(chart.getByText('By market')).toBeVisible();
  await chart.getByRole('button', { name: /Split by/ }).click();
  await page.getByRole('option', { name: 'Area type' }).click();
  await expect(chart.getByRole('listitem')).toHaveCount(3);
  await page.keyboard.press('Escape');
  await expect(chart).toBeVisible();
});

test('a question a small seat cannot split is read against the estate', async ({ page }) => {
  await page.goto('/?fast&role=districtLeader&page=dashboard&ask=' + encodeURIComponent('Self-checkout wait in 24-hour urban stores by region'));
  const chart = page.locator('section[aria-label$="customisable chart"]');
  await expect(chart.getByText('yours marked')).toBeVisible();
  await expect(chart.getByText('in this selection')).toBeVisible();
  await expect(page.getByRole('button', { name: '24-hour' })).toHaveAttribute('aria-pressed', 'true');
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

test('the top bar offers the deck and the one-pager as downloads', async ({ page }) => {
  await page.goto('/?fast');
  await page.getByRole('button', { name: 'Downloads' }).click();
  const menu = page.getByRole('menu', { name: 'Downloads' });
  await expect(menu.getByRole('menuitem')).toHaveCount(3);
  await expect(menu.getByRole('menuitem').first()).toHaveAttribute('target', '_blank');
  for (const item of await menu.locator('a[download]').all()) {
    const href = await item.getAttribute('href');
    const res = await page.request.get(new URL(href!, page.url()).toString());
    expect(res.ok()).toBeTruthy();
    expect(res.headers()['content-type']).toContain('pdf');
  }
});

test('a first visit asks for the access code and turns away a wrong one', async ({ page }) => {
  test.skip(!catalog.access.sha256, 'no access code configured');
  await page.goto('/?fast');
  await page.evaluate(() => {
    sessionStorage.setItem('gate-test', '1');
    localStorage.clear();
  });
  await page.reload();
  await expect(page.getByText('Enter the access code')).toBeVisible();
  await expect(page.locator('canvas')).toHaveCount(0);
  await page.getByLabel('Access code').fill('not-the-code');
  await page.keyboard.press('Enter');
  await expect(page.getByText('That code does not match')).toBeVisible();
});
