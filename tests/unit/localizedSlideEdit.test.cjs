const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), ts = require('typescript');
require.extensions['.ts'] = (module, filename) => module._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
  compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022},
}).outputText, filename);
const {localizedSlideEdit: edit} = require('../../src/lib/localizedSlideEdit.ts');
const {ensureSlideIdentities: identify} = require('../../src/lib/slideIdentity.ts');
const {detectSlideLanguage} = require('../../src/lib/slideLanguage.ts');

test('reopening keeps the authored tab even when its text is in the other language', () => {
  const block = {content: 'Newly authored English text', contentEn: 'Old translation', editorLanguage: 'ar'};
  assert.equal(detectSlideLanguage(block, 'en'), 'ar');
  assert.equal(detectSlideLanguage({...block, content: 'نص قديم', contentEn: 'نص جديد', editorLanguage: 'en'}, 'ar'), 'en');
  assert.equal(detectSlideLanguage({content: 'English content'}), 'en');
  assert.equal(detectSlideLanguage({content: 'شرح عربي'}), 'ar');
});

test('legacy and duplicate slide/section IDs become stable without changing saved content', () => {
  const original = {title: 'Lesson', slides: [
    {content: 'No ID', sections: [{content: 'Section'}]},
    {id: 'saved-id', contentEn: 'First', sections: [{id: 1}, {id: 1}]},
    {id: 'saved-id', contentEn: 'Second'},
    {blockId: 'legacy-id', content: 'Imported'},
  ]};
  const before = JSON.stringify(original), result = identify(original);
  assert.equal(JSON.stringify(original), before);
  assert.equal(new Set(result.slides.map(slide => String(slide.id))).size, 4);
  assert.equal(result.slides[1].id, 'saved-id');
  assert.equal(result.slides[2].blockId, 'saved-id');
  assert.equal(result.slides[3].id, 'legacy-id');
  assert.notEqual(result.slides[1].sections[0].id, result.slides[1].sections[1].id);
  assert.equal(result.slides[0].content, 'No ID');
  assert.equal(identify(result), result);
  assert.equal(identify({slides: null}).slides, null);
});

test('automatic translation uses the new source even when pasted in the other language tab', () => {
  assert.deepEqual(edit('قديم', 'Old source', '<p>New source</p>', 'ar', true), {ar: '<p>New source</p>', en: '<p>New source</p>'});
  assert.deepEqual(edit('قديم', 'Old source', '<p>شرح جديد \\(x+y\\)</p>', 'en', true), {ar: '<p>شرح جديد \\(x+y\\)</p>', en: '<p>شرح جديد \\(x+y\\)</p>'});
  assert.deepEqual(edit('قديم', 'Old title', 'New title', 'ar', true, false), {ar: 'New title', en: 'New title'});
});
test('correct-language edits and manual bilingual wording remain independent', () => {
  assert.deepEqual(edit('صياغة عربية', 'Old', 'New', 'en', true), {ar: 'صياغة عربية', en: 'New'});
  assert.deepEqual(edit('قديم', 'Reviewed English', 'شرح جديد', 'ar', true), {ar: 'شرح جديد', en: 'Reviewed English'});
  assert.deepEqual(edit('قديم', 'Reviewed English', 'New', 'ar', false), {ar: 'New', en: 'Reviewed English'});
  assert.deepEqual(edit('قديم', 'Reviewed English', '', 'ar', true), {ar: '', en: 'Reviewed English'});
});
test('math alone does not replace the other language and manual English mirrors only legacy English', () => {
  assert.deepEqual(edit('شرح', 'Reviewed', '\\(x+y\\)', 'ar', true), {ar: '\\(x+y\\)', en: 'Reviewed'});
  assert.deepEqual(edit('Old', 'Old', 'New', 'en', false), {ar: 'New', en: 'New'});
});
