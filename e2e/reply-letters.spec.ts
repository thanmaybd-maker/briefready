import { expect, test } from './fixtures';

// The client message tells the client "Reply with the number and a letter, like 1A, 2C". A reply in exactly that
// format must merge (judge pass, 11 Dec: it merged nothing), and every question must offer replies that answer it
// (the blog's "launch, later, or not at all?" question offered "Just a contact form").
const REQUEST =
  'Hi, we run a bakery in Pune. Need a website with menu, online cake orders and a contact page. ' +
  'Budget around 40-50k. Launch before Christmas if possible. Maybe a blog too?';

/** A question's number in the copied message and the lettered replies under it. */
function questionIn(message: string, pattern: RegExp): { n: number; options: string[] } {
  const lines = message.split(/\r?\n/);
  const at = lines.findIndex((l) => /^\s*\d+[.)]\s/.test(l) && pattern.test(l));
  expect(at, `the copied message should ask about ${pattern}`).toBeGreaterThanOrEqual(0);
  const options: string[] = [];
  for (let j = at + 1; j < lines.length && /^\s+[A-H]\)\s/.test(lines[j]!); j++) options.push(lines[j]!.replace(/^\s+[A-H]\)\s/, '').trim());
  return { n: Number(/^\s*(\d+)/.exec(lines[at]!)![1]), options };
}
const letterOf = (q: { options: string[] }, option: string): string => {
  const i = q.options.indexOf(option);
  expect(i, `option "${option}" should be offered`).toBeGreaterThanOrEqual(0);
  return String.fromCharCode(65 + i);
};

test('a reply in the message\'s own "1A, 2C" format merges', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto('/');
  await page.getByLabel('Client request').fill(REQUEST);
  await page.getByRole('button', { name: 'Review request', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Your brief', exact: true })).toBeVisible();
  await page.getByRole('button', { name: /^Proceed: see what changed/ }).click();
  await page.getByRole('button', { name: /^Proceed: \d+ client question/ }).click();
  while (await page.getByRole('button', { name: /Ask the client/i }).isVisible().catch(() => false)) {
    await page.getByRole('button', { name: /Ask the client/i }).click();
    await page.waitForTimeout(260);
  }

  await page.getByRole('button', { name: 'Copy message for the client' }).click();
  const sent = await page.evaluate(() => navigator.clipboard.readText());
  expect(sent).toMatch(/Reply with the number and a letter/);
  const date = questionIn(sent, /exact date|go live/i);
  const blog = questionIn(sent, /blog/i);
  const budget = questionIn(sent, /budget/i);
  expect(blog.options).toEqual(['Needed at launch', 'Later, after launch', 'Not needed']);

  const blogPick = `${blog.n}${letterOf(blog, 'Later, after launch')}`;
  const reply = `${date.n}${letterOf(date, 'Within 1–2 months')}, ${blogPick}, ${budget.n}${letterOf(budget, 'Please quote first')}`;
  await page.getByRole('button', { name: 'Paste client reply' }).click();
  await page.getByLabel(/Paste the client's reply/i).fill(reply);
  await page.getByRole('button', { name: 'Check reply' }).click();
  await expect(page.getByRole('heading', { name: 'Review changes from Reply 1' })).toBeVisible();
  await expect(page.locator('.reply-review p').first()).toContainText(/^3 proposed changes/);

  // The quote of each change is the client's own letter; the option it stood for is named beside it.
  const changes = page.locator('.reply-review__col--changes');
  await expect(changes.getByRole('button', { name: `“${blogPick}” (in reply)` }).first()).toBeVisible();
  await expect(changes.getByText(new RegExp(`picks [A-H] for question ${blog.n}: "Later, after launch"`)).first()).toBeVisible();

  // B3: Moves-to-later card shows only the deferred item and its new phase, never existing launch features.
  const deferCard = changes.locator('.reply-change-card--defers');
  await expect(deferCard).toContainText(/Blog/i);
  await expect(deferCard).toContainText('Later (phase 2)');
  await expect(deferCard).not.toContainText(/Online cake orders/i);
  await expect(deferCard).not.toContainText('Before:');

  // "Please quote first" keeps the budget open: shown, not ticked.
  await page.getByRole('button', { name: /Apply 2 changes/i }).click();
  await expect(page.getByText('Brief updated from reply 1')).toBeVisible();
  const status = page.getByRole('region', { name: 'Sent question status' });
  const dateRow = status.locator('.reply-sent-status__row', { hasText: /exact date|go live/i });
  const blogRow = status.locator('.reply-sent-status__row', { hasText: /blog/i });
  const budgetRow = status.locator('.reply-sent-status__row', { hasText: /budget/i });
  await expect(dateRow).toContainText('Answered');
  await expect(blogRow).toContainText('Answered');
  await expect(budgetRow).toContainText('Still open');

  // B5: Answered and Still open badges align along the right edge without wrapping below the text on mobile.
  const answeredBox = await blogRow.locator('.tag').boundingBox();
  const openBox = await budgetRow.locator('.tag').boundingBox();
  const openTextBox = await budgetRow.locator('.reply-sent-status__text').boundingBox();
  expect(answeredBox && openBox && openTextBox).toBeTruthy();
  expect(Math.abs((answeredBox!.x + answeredBox!.width) - (openBox!.x + openBox!.width))).toBeLessThanOrEqual(2);
  expect(openBox!.y).toBeLessThan(openTextBox!.y + openTextBox!.height);
});
