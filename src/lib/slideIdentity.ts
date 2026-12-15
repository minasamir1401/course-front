type SlideSource = 'slides' | 'questions' | 'assignments';

function identify(items: any[]): any[] {
  const used = new Set<string>();
  let changed = false;
  const result = items.map(item => {
    if (!item || typeof item !== 'object') return item;
    const existing = item.id ?? item.blockId ?? item._id;
    const valid = (typeof existing === 'string' && existing.trim() !== '') || typeof existing === 'number';
    const id = valid && !used.has(String(existing)) ? existing : crypto.randomUUID();
    used.add(String(id));
    const sections = Array.isArray(item.sections) ? identify(item.sections) : item.sections;
    if (id === item.id && sections === item.sections) return item;
    changed = true;
    // Retain a legacy identity so the server's deletion guard can still match
    // two saved slides that originally shared the same ID.
    const legacyAlias = existing != null && id !== existing && item.blockId == null
      ? { blockId: existing } : {};
    return { ...item, ...legacyAlias, id, ...(sections !== item.sections ? { sections } : {}) };
  });
  return changed ? result : items;
}

/** Give imported/legacy slides stable identities before editing or reordering them. */
export function ensureSlideIdentities<T extends Record<string, any>>(lesson: T, source: SlideSource = 'slides'): T {
  if (!Array.isArray(lesson?.[source])) return lesson;
  const items = identify(lesson[source]);
  return items === lesson[source] ? lesson : { ...lesson, [source]: items };
}
