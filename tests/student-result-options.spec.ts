import {test, expect} from '@playwright/test';
import {studentSession, result, questions} from './helpers/studentWorkspace';

for (const language of ['ar', 'en']) test(`result options keep words readable beside feedback ${language}`, async ({page}) => {
 test.setTimeout(90000);
 await studentSession(page, language);
 await page.route('https://fonts.googleapis.com/**', route => route.abort());
 await page.emulateMedia({reducedMotion: 'reduce'});
 const options = ['X — خلية عضلية واحدة', 'Y — نسيج عضلي', 'Z — المعدة', 'W — الجهاز الهضمي'];
 const optionsEn = ['X — Single muscle cell', 'Y — Muscle tissue', 'Z — Stomach', 'W — Digestive system'];
 const answers = [0, 1, null].map((selected, index) => ({
  id: `option-answer-${index}`, selectedAnswer: selected === null ? null : options[selected], isCorrect: selected === 0,
  question: {...questions[0], id: `option-question-${index}`, text: 'حدد مستوى التنظيم الحيوي الصحيح.', textEn: 'Identify the correct biological organization level.', options, optionsEn, correctAnswer: options[0], explanation: 'الخلية هي الوحدة الأساسية.', explanationEn: 'The cell is the basic unit.'},
 }));
 await page.route('**/api/exams/submissions/submission', route => route.fulfill({json: {...result, answers}}));
 for (const width of [320, 390, 768, 1280]) {
  await page.setViewportSize({width, height: 844});
  await page.goto('/exams/result/submission');
  const badge = page.getByText(language === 'ar' ? 'إجابتك الصحيحة' : 'Your Answer (Correct)', {exact: true}).first();
  await badge.waitFor();
  const card = badge.locator('../..');
  await card.scrollIntoViewIfNeeded();
  const content = card.locator('.prose').first();
  await expect(content).toHaveText(language === 'en' ? optionsEn[0] : options[0]);
  const bodyBox = (await content.boundingBox())!, statusBox = (await badge.boundingBox())!, cardBox = (await card.boundingBox())!;
  expect(bodyBox.width).toBeGreaterThanOrEqual(120);
  expect(statusBox.y).toBeGreaterThanOrEqual(bodyBox.y + bodyBox.height - 1);
  expect(cardBox.x).toBeGreaterThanOrEqual(0); expect(cardBox.x + cardBox.width).toBeLessThanOrEqual(width);
  const wordLines = await content.evaluate((element, word) => {
   const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
   while (walker.nextNode()) {
    const node = walker.currentNode, index = node.textContent!.indexOf(word);
    if (index < 0) continue;
    const range = document.createRange(); range.setStart(node, index); range.setEnd(node, index + word.length);
    return Array.from(range.getClientRects()).filter(rect => rect.width > 0).length;
   }
   return 0;
  }, language === 'en' ? 'Single' : 'عضلية');
  expect(wordLines).toBe(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await expect(page.getByText(language === 'ar' ? 'إجابتك' : 'Your Answer', {exact: true})).toBeVisible();
  await expect(page.getByText(language === 'ar' ? 'الإجابة النموذجية' : 'Model Answer', {exact: true}).first()).toBeVisible();
  if (width === 390) await page.screenshot({path: `../artifacts/result-options/${language}-390.png`, fullPage: true});
 }
});
