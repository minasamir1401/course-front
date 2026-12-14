import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ts = require('typescript');
const servicePath = fileURLToPath(new URL('../../src/lib/translationService.ts', import.meta.url));

function loadTranslationService(mockFetch) {
  const code = ts.transpileModule(fs.readFileSync(servicePath, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  }).outputText;
  const mod = { exports: {} };
  const localRequire = (id) => {
    if (id === './richTextMath') return require(fileURLToPath(new URL('../../src/lib/richTextMath.ts', import.meta.url)));
    if (id === './api') return { API_URL: 'http://localhost:3000/api' };
    return require(id);
  };
  new Function('require', 'module', 'exports', 'fetch', code)(
    localRequire,
    mod,
    mod.exports,
    mockFetch
  );
  return mod.exports;
}

test('translateText masks base64 media before network call and restores it in result', async () => {
  let capturedBody = null;
  const mockFetch = async (url, options) => {
    capturedBody = JSON.parse(options.body);
    return new Response(JSON.stringify({
      translatedText: capturedBody.text.replace('مرحبا', 'Hello')
    }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };

  const { translateText } = loadTranslationService(mockFetch);
  const input = '<p><img src="data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==" /> مرحبا بالعالم</p>';
  const result = await translateText(input, 'ar', 'en');

  assert.ok(capturedBody.text.includes('__CLIENT_MEDIA_0__'));
  assert.ok(!capturedBody.text.includes('data:image/png;base64'));
  assert.ok(result.includes('data:image/png;base64,iVBORw0KGgoAAAANSUhEUg=='));
  assert.ok(result.includes('Hello'));
});

test('translateBatch masks base64 media across multiple batch items and restores them', async () => {
  let capturedBody = null;
  const mockFetch = async (url, options) => {
    capturedBody = JSON.parse(options.body);
    return new Response(JSON.stringify({
      translations: capturedBody.texts.map(t => t.replace('سؤال', 'Question'))
    }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };

  const { translateBatch } = loadTranslationService(mockFetch);
  const inputs = [
    '<p><img src="data:image/jpeg;base64,/9j/4AAQSkZJRg==" /> سؤال 1</p>',
    'سؤال 2 بدون صور'
  ];
  const results = await translateBatch(inputs, 'ar', 'en');

  assert.ok(capturedBody.texts[0].includes('__CLIENT_MEDIA_0__'));
  assert.ok(!capturedBody.texts[0].includes('data:image/jpeg;base64'));
  assert.ok(results[0].includes('data:image/jpeg;base64,/9j/4AAQSkZJRg=='));
  assert.ok(results[0].includes('Question 1'));
  assert.ok(results[1].includes('Question 2'));
});


function echoTranslation(calls) {
  return async (_url, options) => {
    const payload = JSON.parse(options.body); calls.push(payload);
    const translate = text => text.replaceAll('Explain', 'اشرح').replaceAll('First step', 'الخطوة الأولى');
    return Response.json(payload.texts ? { translations: payload.texts.map(translate) } : { translatedText: translate(payload.text) });
  };
}
function longEquation(terms = 85) {
  const formula = Array.from({length: terms}, (_, i) => String.raw`\frac{x_{${i}}^2+\sqrt{y_{${i}}}}{1+z_{${i}}}`).join('+');
  const rendered = require('katex').renderToString(formula);
  return `<span class="math-tex" data-latex="${formula}">${rendered}</span>`;
}

test('large Explanation equations travel as compact markers and return byte for byte', async () => {
  const calls = [], equation = longEquation();
  assert(equation.length > 200_000, 'Reproduce a real KaTeX tree exceeding the server body limit');
  const {translateText} = loadTranslationService(echoTranslation(calls));
  const source = `<p>Explain this formula: ${equation}</p>`;
  const result = await translateText(source, 'en', 'ar');
  assert.equal(result, source.replace('Explain', 'اشرح'));
  assert.equal(calls.length, 1); assert(calls[0].text.length < 1000);
  assert(!calls[0].text.includes('data-latex')); assert(!calls[0].text.includes('katex'));
});

test('batch explanations split long prose without cutting equations or changing order', async () => {
  const calls = [], equation = longEquation(30);
  const source = '<div>' + Array.from({length: 140}, (_, i) => `<p>Explain First step ${i}: ${'word '.repeat(14)}${i % 17 === 0 ? equation : ''}</p>`).join('') + '</div>';
  const {translateBatch} = loadTranslationService(echoTranslation(calls));
  const results = await translateBatch([source, '<p>Explain another item.</p>', ''], 'en', 'ar', [0]);
  assert.equal(results[0], source.replaceAll('Explain', 'اشرح').replaceAll('First step', 'الخطوة الأولى'));
  assert.equal(results[1], '<p>اشرح another item.</p>'); assert.equal(results[2], '');
  assert(calls.flatMap(payload => payload.texts).length > 2, 'Long explanations are split before batching');
  for (const payload of calls) {
    assert(payload.texts.length <= 45);
    assert(payload.texts.reduce((sum, text) => sum + text.length, 0) <= 140_000);
    assert(!JSON.stringify(payload).includes('data-latex'));
  }
});

test('LaTeX delimiters, environments and media are preserved together', async () => {
  const calls = [], {translateText} = loadTranslationService(echoTranslation(calls));
  const source = String.raw`<p>Explain \(\frac{x}{y}\), $$a+b$$, $c+d$, \[e=f\], \begin{align}g &= h\\ i &= j\end{align}<img src="data:image/png;base64,AAAA"/></p>`;
  const result = await translateText(source, 'en', 'ar');
  assert.equal(result, source.replace('Explain', 'اشرح'));
  assert(!calls[0].text.includes('frac')); assert(!calls[0].text.includes('begin{align}'));
});

test('missing or duplicated math markers keep the entire original explanation', async () => {
  const source = '<p>Explain \\(x+y\\)</p>';
  for (const duplicate of [false, true]) {
    const {translateText} = loadTranslationService(async (_url, options) => {
      const payload = JSON.parse(options.body), marker = payload.text.match(/<span data-klevro-translation-math="[^"]+"><\/span>/)[0];
      return Response.json({ translatedText: payload.text.replace('Explain', 'اشرح').replace(marker, duplicate ? marker + marker : '') });
    });
    assert.equal(await translateText(source, 'en', 'ar'), source);
  }
});

test('HTML attributes and existing marker-like source strings stay unchanged', async () => {
  const calls = [], {translateText} = loadTranslationService(echoTranslation(calls));
  const source = '<p title="Use \\(x+y\\)" data-marker="__KLEVRO_TRANSLATION_MATH_">Explain \\(a+b\\)</p>';
  assert.equal(await translateText(source, 'en', 'ar'), source.replace('Explain', 'اشرح'));
});
