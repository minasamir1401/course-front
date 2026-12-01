/** Locate non-overlapping leaf blocks without backtracking over unmatched open tags. */
export function htmlBlockRanges(html: string): { start: number; end: number }[] {
  const tags = /<\/?(p|div|li|td|th|h[1-6])\b[^<>]*>/gi;
  const stack: { tag: string; start: number; child: boolean }[] = [];
  const ranges: { start: number; end: number }[] = [];
  let match: RegExpExecArray | null;
  while ((match = tags.exec(html))) {
    const tag = match[1].toLowerCase();
    if (match[0][1] !== '/') {
      if (stack.length >= 128) return []; // Bounded work for malformed/deep HTML.
      if (stack.length) stack[stack.length - 1].child = true;
      stack.push({ tag, start: match.index, child: false });
    } else {
      const open = stack[stack.length - 1];
      if (open?.tag === tag) {
        stack.pop();
        if (!open.child) ranges.push({ start: open.start, end: tags.lastIndex });
      }
    }
  }
  return ranges;
}

export function replaceHtmlBlocks(html: string, replace: (block: string) => string): string {
  const chunks: string[] = [];
  let cursor = 0;
  for (const { start, end } of htmlBlockRanges(html)) {
    chunks.push(html.slice(cursor, start), replace(html.slice(start, end)));
    cursor = end;
  }
  chunks.push(html.slice(cursor));
  return chunks.join('');
}

/** Remove complete MathML blocks in one pass; incomplete markup stays untouched. */
export function stripMathHtml(html: string): string {
  const tags = /<\/?math\b[^<>]*>/gi;
  const chunks: string[] = [];
  let depth = 0, start = 0, cursor = 0;
  let match: RegExpExecArray | null;
  while ((match = tags.exec(html))) {
    if (match[0][1] !== '/') {
      if (depth++ === 0) start = match.index;
    } else if (depth && --depth === 0) {
      chunks.push(html.slice(cursor, start), ' ');
      cursor = tags.lastIndex;
    }
  }
  chunks.push(html.slice(cursor));
  return chunks.join('');
}
