import { test, expect } from '@playwright/test';
import katex from 'katex';
import { serverSession } from './helpers/serverSession';

for (const role of ['SUPER_ADMIN', 'TEACHER'] as const) {
 test(`${role}: long explanation translates without shortening its equation`, async ({page}) => {
  test.setTimeout(90000);
  const prefix = role === 'SUPER_ADMIN' ? 'super-admin' : 'school-admin';
  const user = {id: 'translation-author', role, name: 'Author', schoolId: 'school', status: 'ACTIVE'};
  await serverSession(page, role);
  await page.addInitScript(({prefix, user}) => {
   localStorage.setItem(prefix.replace('-', '_') + '_token', 'cookie_auth');
   localStorage.setItem(prefix.replace('-', '_') + '_user', JSON.stringify(user));
   localStorage.setItem('lms_lang', 'ar'); localStorage.setItem('klevro_auto_translate_manual_v2', 'true');
  }, {prefix, user});
  const payloads: any[] = [];
  await page.route('https://fonts.googleapis.com/**', route => route.abort());
  await page.route('**/api/**', async route => {
   const path = new URL(route.request().url()).pathname;
   if (path === '/api/translate') {
    const payload = route.request().postDataJSON(); payloads.push(payload);
    const translate = (text: string) => text.replaceAll('Explain', 'اشرح').replaceAll('Use this method', 'استخدم هذه الطريقة');
    return route.fulfill({json: payload.texts ? {translations: payload.texts.map(translate)} : {translatedText: translate(payload.text)}});
   }
   if (path === '/api/auth/me') return route.fulfill({json: {authenticated: true, user}});
   if (path === '/api/exams/long-explanation') return route.fulfill({json: {
    id: 'long-explanation', title: 'Algebra', schoolId: 'school', duration: 30, type: 'Exam', status: 'DRAFT', questions: [],
    modules: [{id: 'm-1', title: 'Equations', questions: [], slides: [], subExams: [{id: 's-1', title: 'Quiz', questions: []}]}],
   }});
   return route.fulfill({json: path.includes('/metadata') ? {domains: [], standards: [], indicators: [], outcomes: []} : []});
  });
  await page.goto(`/${prefix}/exams/edit/long-explanation?moduleId=m-1&subExamId=s-1`);
  await page.getByRole('button', {name: '+ إضافة سؤال', exact: true}).click();
  await page.getByRole('button', {name: 'English (EN)', exact: true}).click();
  const editors = page.locator('.editor-content');
  await editors.nth(0).fill('Explain the solution');
  await editors.nth(1).fill('Use this method');
  await page.getByRole('button', {name: 'إضافة شرح وتفسير', exact: true}).click();
  const formula = Array.from({length: 85}, (_, i) => String.raw`\frac{x_{${i}}^2+\sqrt{y_{${i}}}}{1+z_{${i}}}`).join('+');
  const explanation = `<p>Explain this long equation:</p><span class="math-tex" data-latex="${formula}">${katex.renderToString(formula)}</span>`;
  expect(explanation.length).toBeGreaterThan(200000);
  await editors.nth(2).evaluate((editor, html) => {
   editor.innerHTML = html; editor.dispatchEvent(new InputEvent('input', {bubbles: true}));
  }, explanation);
  await page.getByRole('button', {name: 'العربية (Arabic)', exact: true}).click();
  await expect(editors.nth(2)).toContainText('اشرح', {timeout: 20000});
  await expect(editors.nth(2).locator('.math-tex[data-latex]')).toHaveAttribute('data-latex', formula);
  await expect(editors.nth(2)).not.toContainText('__KLEVRO_TRANSLATION');
  expect(payloads.length).toBeGreaterThan(0);
  expect(payloads.every(payload => JSON.stringify(payload).length < 200000)).toBe(true);
  expect(payloads.every(payload => !JSON.stringify(payload).includes('data-latex'))).toBe(true);
 });
}
