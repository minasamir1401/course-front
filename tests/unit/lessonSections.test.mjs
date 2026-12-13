import test from 'node:test';
import assert from 'node:assert/strict';
import { visibleLessonSections } from '../../src/lib/lessonSections.ts';

test('lesson explanations appear after confirmation and in submitted previews', () => {
  const sections = [{ type: 'EXPLANATION', content: 'Arabic', contentEn: 'English' }, { type: 'HINT', content: 'Hint' }];
  assert.deepEqual(visibleLessonSections({ sections }, false, 'POST_ANSWER_ONLY'), []);
  assert.deepEqual(visibleLessonSections({ sections }, true, 'POST_ANSWER_ONLY'), [sections[0]]);
  assert.deepEqual(visibleLessonSections({ sections: JSON.stringify(sections) }, true, 'POST_ANSWER_ONLY'), [sections[0]]);
  assert.deepEqual(visibleLessonSections({ sections }, true, 'HINT_ONLY'), [sections[1]]);
});
