import {marked} from 'marked';

/** @param {string} s */
const trimBlankEdges = s => s.replace(/^(?:[ \t]*\n)+|(?:\n[ \t]*)+$/g, '');

/** @param {string} s */
const hasContent = s => /[^ \t\r\n]/.test(s);

/**
 * Extracts or unquotes Markdown blockquotes and renders semantic HTML via marked.
 * - 1 blockquote: extracts only that blockquote with leading `> ` stripped.
 * - 2+ blockquotes: keeps surrounding prose, strips `> `, and separates sections with `---`.
 * @param {string} input
 * @returns {{markdown: string, html: string}}
 */
export function unquoteAndRender(input) {
  const normalized = String(input).replace(/\r\n?/g, '\n');
  if (!hasContent(normalized)) {
    throw new Error('No content found in clipboard.');
  }

  /** @type {{isQuote: boolean, parts: string[], firstIsHr: boolean, lastIsHr: boolean}[]} */
  const groups = [];
  let sawBlockquote = false;

  for (const tok of marked.lexer(normalized)) {
    if (tok.type === 'space') continue;

    if (tok.type === 'blockquote') {
      sawBlockquote = true;
      const text = trimBlankEdges(tok.text);
      if (!hasContent(text)) continue;

      const last = groups[groups.length - 1];
      if (last && last.isQuote) {
        last.parts.push(text);
      } else {
        groups.push({isQuote: true, parts: [text], firstIsHr: false, lastIsHr: false});
      }
    } else {
      const text = trimBlankEdges(tok.raw);
      if (!hasContent(text)) continue;

      const isHr = tok.type === 'hr';
      const last = groups[groups.length - 1];
      if (last && !last.isQuote) {
        last.parts.push(text);
        last.lastIsHr = isHr;
      } else {
        groups.push({isQuote: false, parts: [text], firstIsHr: isHr, lastIsHr: isHr});
      }
    }
  }

  if (!sawBlockquote) {
    throw new Error('No blockquote found in clipboard.');
  }
  const quotes = groups.filter(g => g.isQuote);
  if (quotes.length === 0) {
    throw new Error('No content found in blockquote.');
  }

  let markdown;
  if (quotes.length === 1) {
    markdown = quotes[0].parts.join('\n\n');
  } else {
    /** @type {string[]} */
    const out = [];
    let prevLastIsHr = false;
    for (const g of groups) {
      if (out.length > 0 && !prevLastIsHr && !g.firstIsHr) {
        out.push('---');
      }
      out.push(g.parts.join('\n\n'));
      prevLastIsHr = g.lastIsHr;
    }
    markdown = out.join('\n\n');
  }

  return {markdown, html: /** @type {string} */ (marked.parse(markdown, {async: false}))};
}
