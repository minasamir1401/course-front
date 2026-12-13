export function visibleLessonSections(item: any, isSubmitted: boolean, filterType: string = 'ALL'): any[] {
  let sections = item?.sections;
  if (typeof sections === 'string') {
    try { sections = JSON.parse(sections); } catch { sections = []; }
  }
  if (!Array.isArray(sections)) return [];
  return sections.filter(section => {
    if (!section || section.type === 'FEEDBACK') return false;
    if (filterType === 'HINT_ONLY') return section.type === 'HINT';
    if (filterType === 'PRE_QUESTION_ONLY') return section.type === 'WARNING';
    if (filterType === 'POST_ANSWER_ONLY' && ['HINT', 'WARNING'].includes(section.type)) return false;
    return ['HINT', 'WARNING'].includes(section.type) || isSubmitted;
  });
}
