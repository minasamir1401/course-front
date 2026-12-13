export const scopeKeys = ['grades', 'courseIds', 'lessonIds', 'examIds', 'clusterIds', 'activityIds', 'competitionIds'] as const;
export type StudentContentScope = Record<typeof scopeKeys[number], string[]>;
export const emptyContentScope = (): StudentContentScope => ({ grades: [], courseIds: [], lessonIds: [], examIds: [], clusterIds: [], activityIds: [], competitionIds: [] });
export const contentKinds = { course: 'courseIds', lesson: 'lessonIds', exam: 'examIds', cluster: 'clusterIds', activity: 'activityIds', competition: 'competitionIds' } as const;
export const contentGrades = ['الصف الأول الابتدائي', 'الصف الثاني الابتدائي', 'الصف الثالث الابتدائي', 'الصف الرابع الابتدائي', 'الصف الخامس الابتدائي', 'الصف السادس الابتدائي', 'الصف الأول الإعدادي', 'الصف الثاني الإعدادي', 'الصف الثالث الإعدادي', 'الصف الأول الثانوي', 'الصف الثاني الثانوي', 'الصف الثالث الثانوي'];
