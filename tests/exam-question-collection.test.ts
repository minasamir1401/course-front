import assert from "node:assert/strict";
import test from "node:test";

import { collectQuestionsIntoSubExam } from "../src/lib/examQuestionCollection.ts";

test("collection reflects only server-confirmed moves, preserving same-text questions and unconfirmed sources", () => {
  const result = collectQuestionsIntoSubExam({
    module: {
      id: "module-1",
      questions: [
        { id: "module-question", text: "Already in exam" },
        { id: "not-moved-module", text: "Unconfirmed module question" },
      ],
      subExams: [{
        id: "sub-exam-1",
        questions: [{ id: "existing-question", text: "Already in exam" }],
      }],
    },
    subExamId: "sub-exam-1",
    standaloneQuestions: [
      { id: "standalone-question", text: "Standalone question" },
      { id: "not-moved-standalone", text: "Unconfirmed standalone question" },
    ],
    movedQuestionIds: ["module-question", "standalone-question"],
  });

  assert.deepEqual(
    result.module.subExams[0].questions.map((question: any) => question.id),
    ["existing-question", "module-question", "standalone-question"],
  );
  assert.deepEqual(result.module.questions.map((q: any) => q.id), ["not-moved-module"]);
  assert.deepEqual(result.standaloneQuestions.map((q) => q.id), ["not-moved-standalone"]);
  assert.deepEqual(result.movedQuestionIds, ["module-question", "standalone-question"]);
});
