const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), ts = require('typescript');
require.extensions['.ts'] = (module, filename) => module._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
  compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022},
}).outputText, filename);
const {localizedSlideEdit: edit} = require('../../src/lib/localizedSlideEdit.ts');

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
