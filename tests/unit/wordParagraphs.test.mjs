import test from 'node:test';
import assert from 'node:assert/strict';
import { stripWordParagraphTags, sanitizeHtml } from '../../src/lib/sanitize.ts';

test('Word paragraph wrappers disappear without removing the slide text or exponents', () => {
  const raw = '<h2>🔥Warm-Up</h2><p>Look at the pattern.<o:p></o:p></p><p>2<sup>2</sup> = 4<o:p></o:p></p><p><O:P class="MsoNormal">Keep this text</O:P></p>';
  const expected = '<h2>🔥Warm-Up</h2><p>Look at the pattern.</p><p>2<sup>2</sup> = 4</p><p>Keep this text</p>';
  assert.equal(sanitizeHtml(raw), expected);
  assert.equal(sanitizeHtml(sanitizeHtml(raw)), expected);
});

test('already saved escaped Word tags and fully encoded documents are repaired', () => {
  for (const [open, close] of [['&lt;', '&gt;'], ['&amp;lt;', '&amp;gt;'], ['&#60;', '&#62;'], ['&#x3c;', '&#x3e;']]) {
    assert.equal(sanitizeHtml(`<p>3<sup>2</sup> = 9${open}o:p${close}${open}/o:p${close}</p>`), '<p>3<sup>2</sup> = 9</p>');
  }
  assert.equal(sanitizeHtml('&lt;p&gt;Legacy&lt;o:p&gt; text&lt;/o:p&gt;&lt;/p&gt;'), '<p>Legacy text</p>');
});

test('Word cleanup preserves HTML attributes, explicit code examples, tables, images and math', () => {
  const raw = '<p data-latex="x &lt; y" title="&lt;o:p&gt;">x<y<o:p> </o:p></p><table><tr><td>4<sup>2</sup></td></tr></table><img src="/diagram.png"><code>&lt;o:p&gt;</code><pre>&lt;/o:p&gt;</pre>';
  const clean = stripWordParagraphTags(raw);
  assert(clean.includes('data-latex="x &lt; y" title="&lt;o:p&gt;"'));
  assert(clean.includes('<code>&lt;o:p&gt;</code><pre>&lt;/o:p&gt;</pre>'));
  const formula = String.raw`\(\text{<o:p>}\)`;
  assert.equal(stripWordParagraphTags(formula), formula);
  assert(clean.includes('<table><tr><td>4<sup>2</sup></td></tr></table><img src="/diagram.png">'));
  assert(sanitizeHtml(clean).includes('x&lt;y'));
});

test('repairing Word wrappers never bypasses content sanitization', () => {
  const clean = sanitizeHtml('<p><o:p>Safe</o:p><script>alert(1)</script><img src="/diagram.png" onerror="alert(1)"></p>');
  assert(clean.includes('Safe'));
  assert.doesNotMatch(clean, /<script|onerror=/i);
});
