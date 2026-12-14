import { expect, test } from './fixtures';

test('browser navigation preserves the review and the cloud opt-out survives a new brief', async ({ page }) => {
  await page.goto('/');
  const cloud = page.getByRole('checkbox', {name:'Cloud refinement', exact:true}).first();
  await cloud.uncheck();
  await page.getByLabel('Client request', {exact:true}).fill('Build a website for a local shop. Budget ₹25,000.');
  await page.getByRole('button', {name:'Review request'}).click();
  const step = page.locator('.stepper__btn[aria-current=step]');
  await page.getByRole('button', {name:/^Proceed: see what changed/}).click();
  await page.getByRole('button', {name:'Client questions',exact:true}).click();
  await expect(step).toContainText('Client questions');
  await page.goBack();
  await expect(step).toContainText('What changed');
  await page.goBack();
  await expect(step).toContainText('Brief');
  await expect(page.locator('.brief-page')).toContainText('25,000');
  await page.goForward();
  await expect(step).toContainText('What changed');
  await page.locator('.masthead__home').click();
  const confirm = page.getByRole('button', {name:'Confirm new brief'});
  if (await confirm.isVisible()) await confirm.click();
  await expect(cloud).not.toBeChecked();
  await page.reload();
  await expect(cloud).not.toBeChecked();
});

test('AI choices remain separate from confirmed work in the client preview and message', async ({page}) => {
  await page.setViewportSize({width: test.info().project.name === 'mobile' ? 360 : 1366, height:768});
  await page.goto('/');
  await page.getByLabel('Client request', {exact:true}).fill('Build a modern website quickly');
  await page.getByRole('checkbox', {name:'Cloud refinement',exact:true}).first().uncheck();
  await page.getByRole('button', {name:'Review request'}).click();
  await page.getByRole('button', {name:/Let AI decide all/i}).first().click();
  await expect(page.locator('.open-item')).toHaveCount(0);
  await page.getByRole('button',{name:'Ask client', exact:true}).click();
  await expect(page.getByRole('img',{name:'Brief readiness 100 percent'})).toBeVisible();
  await expect(page.locator('.send__preview')).not.toContainText(/\[Scope #/);
  await page.getByRole('button',{name:'Preview as client'}).click();
  const preview = page.getByRole('region',{name:'Client scope confirmation view'});
  await expect(preview).toContainText(/proposed|assumptions/i);
  await expect(preview).toContainText(/hosting and domain/i);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
test('outgoing wording fits its field with one question selected at phone and laptop widths', async ({page}) => {
  await page.goto('/');
  await page.getByLabel('Client request', {exact:true}).fill('Build a modern website quickly');
  await page.getByRole('checkbox', {name:'Cloud refinement',exact:true}).first().uncheck();
  await page.getByRole('button', {name:'Review request'}).click();
  await page.getByRole('button',{name:'Ask client',exact:true}).click();
  const checked = page.locator('.outgoing-preview input:checked');
  await expect(checked.first()).toBeVisible();
  for (const box of (await checked.all()).slice(1).reverse()) await box.uncheck();
  await expect(checked).toHaveCount(1);
  const fields = page.locator('.outgoing-preview textarea');
  await expect(fields.first()).toBeVisible();
  for (const width of [360,390,1366]) {
    await page.setViewportSize({width,height:768});
    expect(await fields.evaluateAll(list => list.every(el =>
      el.scrollHeight <= el.clientHeight + 1 && el.scrollWidth <= el.clientWidth + 1))).toBe(true);
  }
  const text = await page.locator('.send__preview').textContent();
  expect(text).toMatch(/\n1\. [^\n]+\n   A\) [^\n]+\n   B\)/);
  expect(text).not.toContain('[Scope #');
});
