import {test} from 'node:test';
import assert from 'node:assert';
import {getConverter} from '../../src/converter.js';
import {cleanHTML} from '../../src/cleaner.js';

test('converter: turndown should convert HTML to Markdown', async () => {
  const converter = await getConverter('turndown');
  const html = '<h1>Hello</h1>';
  const markdown = converter.convert(html);
  assert.strictEqual(markdown.trim(), '# Hello');
});

test('converter: unknown converter should throw error', async () => {
  await assert.rejects(
    async () => {
      await getConverter('non-existent');
    },
    {
      message: 'Unknown converter: non-existent. Available converters: turndown, pandoc',
    }
  );
});

test('converter: turndown should convert math-block and math-inline correctly', async () => {
  const converter = await getConverter('turndown');
  
  // Math block
  const blockHtml = '<div class="math-block animating" data-math="P(\\text{Unknown} \\mid \\mathbf{x}) = 1">xxx</div>';
  const blockMarkdown = converter.convert(blockHtml);
  assert.strictEqual(blockMarkdown.trim(), '$$\nP(\\text{Unknown} \\mid \\mathbf{x}) = 1\n$$');
  
  // Math inline
  const inlineHtml = '<span class="math-inline" data-math="d(\\mathbf{x}, \\boldsymbol{\\mu}_k) = 2">xxx</span>';
  const inlineMarkdown = converter.convert(inlineHtml);
  assert.strictEqual(inlineMarkdown.trim(), '$d(\\mathbf{x}, \\boldsymbol{\\mu}_k) = 2$');
});

test('converter: turndown escapes pipes inside table cells', async () => {
  const converter = await getConverter('turndown');
  const html = '<table><thead><tr><th>Expression</th><th>Meaning</th></tr></thead><tbody><tr><td>a | b</td><td>Bitwise OR</td></tr></tbody></table>';
  const md = converter.convert(html);
  assert.ok(md.includes('a \\| b'));
  assert.ok(md.includes('| Bitwise OR |'));
});

test('converter: turndown handles <br> and multi-line content inside table cells', async () => {
  const converter = await getConverter('turndown');
  const html = '<table><thead><tr><th>Col A</th><th>Col B</th></tr></thead><tbody><tr><td>Line 1<br>Line 2</td><td>Val</td></tr></tbody></table>';
  const md = converter.convert(html);
  assert.ok(md.includes('Line 1<br>Line 2'));
  // Ensure it did not split into a separate row
  const rows = md.trim().split('\n').filter(Boolean);
  assert.strictEqual(rows.length, 3); // header, divider, single data row
});

test('converter: turndown converts td-only tables into valid GFM tables', async () => {
  const converter = await getConverter('turndown');
  const html = '<table><tbody><tr><td>Row 1 Col 1</td><td>Row 1 Col 2</td></tr><tr><td>Row 2 Col 1</td><td>Row 2 Col 2</td></tr></tbody></table>';
  const md = converter.convert(html);
  assert.ok(md.includes('|  |  |'));
  assert.ok(md.includes('| --- | --- |'));
  assert.ok(md.includes('| Row 1 Col 1 | Row 1 Col 2 |'));
  assert.ok(md.includes('| Row 2 Col 1 | Row 2 Col 2 |'));
});

test('converter: turndown handles colspan in table cells', async () => {
  const converter = await getConverter('turndown');
  const html = '<table><thead><tr><th colspan="2">Merged Header</th></tr></thead><tbody><tr><td>Cell 1</td><td>Cell 2</td></tr></tbody></table>';
  const md = converter.convert(html);
  assert.ok(md.includes('| Merged Header | |'));
  assert.ok(md.includes('| --- | --- |'));
  assert.ok(md.includes('| Cell 1 | Cell 2 |'));
});

test('converter: turndown converts bare <pre> without <code> to fenced block', async () => {
  const converter = await getConverter('turndown');
  const html = cleanHTML('<pre>line 1\n  line 2\nline 3</pre>');
  const md = converter.convert(html);
  assert.ok(md.startsWith('```'));
  assert.ok(md.includes('line 1\n  line 2\nline 3'));
  assert.ok(md.trim().endsWith('```'));
});

test('converter: turndown keeps <code><a href="...">...</a></code> clickable', async () => {
  const converter = await getConverter('turndown');
  const html = cleanHTML('<p><code><a href="https://example.com">https://example.com</a></code></p>');
  const md = converter.convert(html);
  assert.strictEqual(md.trim(), '[`https://example.com`](https://example.com)');
});

test('converter: turndown couples definition terms and descriptions', async () => {
  const converter = await getConverter('turndown');
  const html = '<dl><dt>Markdown</dt><dd>A lightweight markup language.</dd><dt>HTML</dt><dd>Hypertext Markup Language.</dd></dl>';
  const md = converter.convert(html);
  assert.ok(md.includes('Markdown  \nA lightweight markup language.'));
  assert.ok(md.includes('HTML  \nHypertext Markup Language.'));
});

test('converter: turndown escapes generic type angle brackets in prose', async () => {
  const converter = await getConverter('turndown');
  const html = '<p>Use Array&lt;string&gt; or Map&lt;string, number&gt; in TS. Also 5 < 10.</p>';
  const md = converter.convert(html);
  assert.ok(md.includes('Array\\<string>'));
  assert.ok(md.includes('Map\\<string, number>'));
  assert.ok(md.includes('5 < 10'));
});


