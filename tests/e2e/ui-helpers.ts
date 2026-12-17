import { expect, type Page } from '@playwright/test';
export async function expectCompactSpacing(page: Page) {
  const violations = await page.evaluate(() => {
    const properties = ['paddingTop','paddingRight','paddingBottom','paddingLeft','marginTop','marginRight','marginBottom','marginLeft'] as const;
    const failures: { element: string; property: string; value: number }[] = [];
    for (const element of document.querySelectorAll('body *')) {
      if (!element.getClientRects().length) continue;
      const style = getComputedStyle(element);
      for (const property of properties) { const value = parseFloat(style[property]); if (Number.isFinite(value) && Math.abs(value) > 30.5) failures.push({ element: `${element.tagName}.${String(element.className).slice(0,80)}`, property, value }); }
    }
    return failures.slice(0,12);
  });
  expect(violations, 'Visible padding and margins must be at most 30px').toEqual([]);
}
