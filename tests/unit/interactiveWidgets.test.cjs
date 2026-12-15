const {test} = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), ts = require('typescript');
require.extensions['.ts'] = (module, filename) => {
  const original = module.require.bind(module);
  module.require = name => original(name.startsWith('@/') ? path.resolve(__dirname, '../../src', name.slice(2)) : name);
  module._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), {compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022}}).outputText, filename);
};
const data = require('../../src/lib/interactiveQuestionData.ts');
const {isAnswerCorrect} = require('../../src/lib/answerEvaluation.ts');
const {parseInteractiveFromExcel} = require('../../src/lib/slidesExcelWorkbook.ts');
const {normalizePersistedExamQuestion} = require('../../src/lib/persistedExamQuestion.ts');
const interaction = require('../../src/lib/questionInteraction.ts');
test('flash card confirmation represents a complete review, while essays require actual text', () => {
  const q = {type:'QUESTION',label:'FLASH_CARD',options:{cards:[{front:'Q1',back:'A1'},{front:'Q2',back:'A2'}]}};
  assert.equal(interaction.questionConfirmLabel(q,'en'),'Finish Review');
  assert.equal(interaction.questionConfirmLabel(q,'ar'),'إنهاء المراجعة');
  assert.equal(interaction.canConfirmQuestion(q,'{"reviewed":[0]}'),false);
  assert.equal(interaction.canConfirmQuestion(q,'{"reviewed":[0,0,99]}'),false);
  assert.equal(interaction.canConfirmQuestion(q,'{"reviewed":[0,1]}'),true);
  assert.equal(interaction.flashCardReviewProgress(q,'{"reviewed":[0,1]}').reviewed,2);
  assert.equal(interaction.canConfirmQuestion({type:'ESSAY'},' \n '),false);
  assert.equal(interaction.canConfirmQuestion({type:'ESSAY'},'First line\nSecond line'),true);
  const loaded = interaction.normalizeLessonQuestion({...q, options:JSON.stringify(q.options)});
  assert.equal(loaded.type,'FLASH_CARD');
  assert.equal(loaded.options.cards[0].front,'Q1');
  assert.equal(interaction.canConfirmQuestion(loaded,'{"reviewed":[0,1]}'),true);
  assert.deepEqual(interaction.normalizeLessonQuestion({type:'MCQ',options:'["A","B"]'}).options,['A','B']);
});
test('loading an exam retains interactive structures and recognizes legacy coerced MCQs', () => {
  const math = normalizePersistedExamQuestion({type:'MCQ',options:'{"equation":"3x+5=20"}',correctAnswer:'5'});
  assert.equal(math.type,'MATH_EQUATION'); assert.deepEqual(math.options,{equation:'3x+5=20'});
  const swipe = normalizePersistedExamQuestion({type:'MCQ',options:{leftGroup:'L',rightGroup:'R',items:['A','B']}});
  assert.equal(swipe.type,'SWIPE_SORT'); assert.deepEqual(swipe.options.items,['A','B']);
  const flash = normalizePersistedExamQuestion({type:'FLASH_CARD',options:'[{"front":"Q","back":"A"}]'});
  assert.equal(flash.options[0].front,'Q');
  assert.equal(data.interactiveQuestionType({type:'MCQ',options:['A','B']}),'MCQ');
});
test('Flash cards imported from Excel remain visible and require reviewing all cards', () => {
  const imported = parseInteractiveFromExcel('FLASH_CARD', 'H2O = Water | NaCl = Salt', [], '');
  assert.equal(data.flashCards(imported.options).length, 2);
  const question = {type: 'FLASH_CARD', ...imported};
  assert.equal(isAnswerCorrect(question, JSON.stringify({reviewed: [0]})), false);
  assert.equal(isAnswerCorrect(question, JSON.stringify({reviewed: [0,1]})), true);
  assert.equal(isAnswerCorrect({type: 'FLASH_CARD', options: {front: 'Q', back: 'A'}}, 'A'), true);
  assert.equal(isAnswerCorrect({type: 'FLASH_CARD', options: {front: 'Q', back: 'A'}}, 'Wrong'), false);
  assert.equal(isAnswerCorrect({type:'FLASH_CARD',options:{front:'سؤال',back:'إجابة'},optionsEn:{front:'Q',back:'Answer'},correctAnswer:'إجابة'}, 'Answer'), true);
  for (const type of ['FLASH_CARD','SWIPE_SORT','MATH_EQUATION']) for (const options of ['[]','{}','{"cards":[]}']) assert.equal(data.usableInteractiveOptions(options,type),false);
});
test('Swipe sorting accepts legacy choices and bilingual keys, but rejects partial or wrong sorting', () => {
  assert.deepEqual(data.swipeSortOptions({leftCategory: 'L', rightCategory: 'R', choices: ['A','B']}).items, ['A','B']);
  const question = {type:'SWIPE_SORT', options:{items:['تفاح','جزر']}, optionsEn:{items:['Apple','Carrot']}, correctAnswer: JSON.stringify({'تفاح':'left','جزر':'right'})};
  assert.equal(isAnswerCorrect(question, JSON.stringify({Apple:'left',Carrot:'right'})), true);
  assert.equal(isAnswerCorrect(question, JSON.stringify({Apple:'left'})), false);
  assert.equal(isAnswerCorrect(question, JSON.stringify({Apple:'right',Carrot:'right'})), false);
});
test('Math equations read imported options and compare numeric LaTeX without executing input', () => {
  const imported = parseInteractiveFromExcel('MATH_EQUATION', '3x + 5 = 20', [], '5');
  assert.equal(data.mathEquation(imported.options), '3x + 5 = 20');
  assert.equal(data.mathEquation({equation:{ar:'س',en:'x'}},'en'), 'x');
  const q = {type:'QUESTION',label:'MATH_EQUATION',correctAnswer:String.raw`\({\Large \frac{35}{6}}\textstyle\)`};
  assert.equal(isAnswerCorrect(q, '35/6'), true);
  assert.equal(isAnswerCorrect({type:'MATH_EQUATION',correctAnswer:'0.5'}, String.raw`\(\frac{1}{2}\)`), true);
  assert.equal(isAnswerCorrect(q, '-35/6'), false);
  assert.equal(data.mathAnswersEqual('1/0','0'), false);
  assert.equal(data.mathAnswersEqual('(1)2','12'), false);
  assert.equal(data.mathAnswersEqual('globalThis.injected=true','1'), false);
  for (const options of [null, 'null', '', 'invalid']) { assert.deepEqual(data.flashCards(options), []); assert.equal(data.mathEquation(options), ''); }
});
