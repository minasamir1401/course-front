type CollectQuestionsArgs = {
  module: any;
  subExamId: string;
  standaloneQuestions?: any[];
  movedQuestionIds: string[];
};

export type QuestionCollectionTarget = { id: string; title: string };
export type StandaloneQuestionCollectionTarget = QuestionCollectionTarget & {
  moduleId: string;
  moduleTitle: string;
};

export function getQuestionCollectionTargets(module: any): QuestionCollectionTarget[] {
  return (Array.isArray(module?.subExams) ? module.subExams : [])
    .filter((subExam: any) => subExam?.id)
    .map((subExam: any) => ({ id: String(subExam.id), title: subExam.title || "Untitled exam" }));
}

export function getStandaloneQuestionCollectionTargets(modules: any[]): StandaloneQuestionCollectionTarget[] {
  return (Array.isArray(modules) ? modules : []).flatMap((module: any) =>
    getQuestionCollectionTargets(module).map((subExam) => ({
      ...subExam,
      moduleId: String(module.id),
      moduleTitle: module.title || "Untitled module",
    })),
  );
}

export function collectQuestionsIntoSubExam({
  module,
  subExamId,
  standaloneQuestions = [],
  movedQuestionIds,
}: CollectQuestionsArgs) {
  const subExams = Array.isArray(module?.subExams) ? module.subExams : [];
  const targetIndex = subExams.findIndex((subExam: any) => String(subExam?.id) === String(subExamId));
  if (targetIndex < 0) {
    return { module, standaloneQuestions, movedQuestionIds: [] as string[] };
  }

  const targetExam = subExams[targetIndex];
  const existingQuestions = Array.isArray(targetExam.questions) ? targetExam.questions : [];
  const moduleQuestions: any[] = Array.isArray(module?.questions) ? module.questions : [];
  const movedIds = new Set(movedQuestionIds);
  const existingIds = new Set(existingQuestions.map((question: any) => String(question.id)));
  const collectedQuestions = [...existingQuestions];
  for (const question of [...moduleQuestions, ...standaloneQuestions]) {
    const id = String(question.id);
    if (!movedIds.has(id) || existingIds.has(id)) continue;
    existingIds.add(id);
    collectedQuestions.push({ ...question, moduleId: module.id, subExamId });
  }
  const keepSource = (question: any) => !movedIds.has(String(question.id));

  return {
    module: {
      ...module,
      questions: moduleQuestions.filter(keepSource),
      subExams: subExams.map((subExam: any, index: number) =>
        index === targetIndex ? { ...subExam, questions: collectedQuestions } : subExam,
      ),
    },
    standaloneQuestions: standaloneQuestions.filter(keepSource),
    movedQuestionIds,
  };
}
