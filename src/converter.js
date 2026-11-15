/**
 * converter.js
 * Handles conversion from HTML to Markdown.
 * Dynamically loads and uses different conversion libraries.
 */

/**
 * @typedef {Object} Converter
 * @property {(html: string) => string} convert
 * @property {() => void} [dispose]
 */

const isBrowser = typeof window !== 'undefined';

/**
 * @returns {Promise<Converter>}
 */
async function getTurndownConverter() {
  /** @type {typeof import('turndown')} */
  let TurndownService;
  /** @type {import('turndown').Plugin | import('turndown').Plugin[] | undefined} */
  let turndownPluginGfm;
  if (isBrowser) {
    const turndownMod = await import('turndown');
    TurndownService = turndownMod.default;
    const gfmMod = await import('turndown-plugin-gfm');
    turndownPluginGfm = gfmMod.gfm;
  } else {
    TurndownService = (await import('turndown')).default;
    turndownPluginGfm = (await import('turndown-plugin-gfm')).gfm;
  }

  const turndownService = new TurndownService({
    headingStyle: 'atx',
    codeBlockStyle: 'fenced',
    emDelimiter: '*',
  });

  if (turndownPluginGfm) {
    turndownService.use(turndownPluginGfm);
  }

  // Escape < when followed by a letter, /, or ! so generic type annotations (e.g. Array<string>)
  // are not swallowed as raw HTML tags by Markdown parsers.
  const originalEscape = turndownService.escape.bind(turndownService);
  turndownService.escape = function (string) {
    const escaped = originalEscape(string);
    return escaped.replace(/<(?=[a-zA-Z/!])/g, '\\<');
  };

  // Definition Lists (<dl><dt><dd>): keep dt and dd coupled via hard line break
  turndownService.addRule('definitionList', {
    filter: ['dt', 'dd'],
    replacement: (content, node) =>
      node.nodeName.toUpperCase() === 'DT' ? `\n\n${content.trim()}  \n` : `${content.trim()}\n\n`,
  });

  // Table Rules: escape |, handle <br>/newlines, handle colspan and td-only tables
  const colspanOf = (/** @type {HTMLElement} */ el) =>
    Math.max(1, parseInt(el.getAttribute('colspan') || '1', 10) || 1);

  const getRowCells = (/** @type {Node} */ tr) =>
    /** @type {HTMLElement[]} */ (
      Array.from(tr.childNodes).filter(
        (n) => n.nodeType === 1 && (n.nodeName.toUpperCase() === 'TH' || n.nodeName.toUpperCase() === 'TD')
      )
    );

  const isHeadingRow = (/** @type {Node} */ tr) => {
    if (!tr?.parentNode) return false;
    if (tr.parentNode.nodeName.toUpperCase() === 'THEAD') return true;
    const cells = getRowCells(tr);
    if (!cells.length || !cells.every((n) => n.nodeName.toUpperCase() === 'TH')) return false;
    const table = /** @type {HTMLElement} */ (tr).closest?.('table');
    return !table || table.querySelector('tr') === tr;
  };

  const tableHasHeading = (/** @type {HTMLElement} */ table) => {
    const firstRow = table.querySelector('tr');
    return !!firstRow && isHeadingRow(firstRow);
  };

  /** @type {Record<string, string>} */
  const alignMap = {left: ':--', right: '--:', center: ':-:'};

  turndownService.addRule('tableCell', {
    filter: ['th', 'td'],
    replacement: (content, node) => {
      const el = /** @type {HTMLElement} */ (node);
      const cells = el.parentNode ? getRowCells(el.parentNode) : [];
      const prefix = cells[0] === el ? '| ' : ' ';
      const cleanContent = content
        .trim()
        .replace(/(?<!\\)\|/g, '\\|')
        .replace(/\n{2,}/g, '<br><br>')
        .replace(/\s*\n\s*/g, '<br>');
      return prefix + cleanContent + ' |' + ' |'.repeat(colspanOf(el) - 1);
    },
  });

  turndownService.addRule('tableRow', {
    filter: 'tr',
    replacement: (content, node) => {
      const el = /** @type {HTMLElement} */ (node);
      let borderCells = '';

      if (isHeadingRow(el)) {
        borderCells = getRowCells(el)
          .map((c, i) => {
            const styleAlign = c.getAttribute('style')?.match(/text-align:\s*(left|right|center)/i)?.[1];
            const align = (c.getAttribute('align') || styleAlign || '').toLowerCase();
            const border = align in alignMap ? alignMap[align] : '---';
            return (i === 0 ? '| ' : '') + Array(colspanOf(c)).fill(`${border} |`).join(' ');
          })
          .join(' ');
      }

      let leadingEmptyHeader = '';
      const table = el.closest?.('table');
      if (table && !tableHasHeading(table) && table.querySelector('tr') === el) {
        const totalCols = getRowCells(el).reduce((sum, c) => sum + colspanOf(c), 0);
        leadingEmptyHeader =
          '| ' + Array(totalCols).fill(' |').join(' ') + '\n| ' + Array(totalCols).fill('--- |').join(' ') + '\n';
      }

      return '\n' + leadingEmptyHeader + content + (borderCells ? '\n' + borderCells : '');
    },
  });

  turndownService.addRule('table', {
    filter: 'table',
    replacement: (content) => '\n\n' + content.replace(/\n{2,}/g, '\n').trim() + '\n\n',
  });

  // Handle Math Blocks: e.g. <div class="math-block" data-math="P(x) = y">
  turndownService.addRule('mathBlock', {
    filter: function (/** @type {HTMLElement} */ node) {
      if (!node.getAttribute || !node.getAttribute('data-math')) return false;
      const className = node.getAttribute('class') || '';
      if (/math-inline/i.test(className)) return false;
      if (/math-block/i.test(className)) return true;
      const tag = node.nodeName.toUpperCase();
      return ['DIV', 'P', 'SECTION', 'BLOCKQUOTE'].includes(tag);
    },
    replacement: function (/** @type {string} */ _content, /** @type {HTMLElement} */ node) {
      const math = (node.getAttribute('data-math') || '').trim();
      return '\n\n$$\n' + math + '\n$$\n\n';
    },
  });

  // Handle Math Inline: e.g. <span class="math-inline" data-math="a + b">
  turndownService.addRule('mathInline', {
    filter: function (/** @type {HTMLElement} */ node) {
      if (!node.getAttribute || !node.getAttribute('data-math')) return false;
      const className = node.getAttribute('class') || '';
      if (/math-block/i.test(className)) return false;
      if (/math-inline/i.test(className)) return true;
      const tag = node.nodeName.toUpperCase();
      return !['DIV', 'P', 'SECTION', 'BLOCKQUOTE'].includes(tag);
    },
    replacement: function (/** @type {string} */ _content, /** @type {HTMLElement} */ node) {
      const math = (node.getAttribute('data-math') || '').trim();
      return '$' + math + '$';
    },
  });

  return {
    convert: (/** @type {string} */ html) => turndownService.turndown(html),
  };
}

/**
 * @returns {Promise<Converter>}
 */
async function getPandocConverter() {
  const pandocModule = await import('./pandoc.js');
  return {
    convert: (/** @type {string} */ html) => {
      const args = '--from html --to gfm --no-highlight --wrap=preserve';
      const markdown = pandocModule.pandoc(args, html);
      return markdown;
    },
    dispose: () => {
      pandocModule.dispose();
    },
  };
}

/** @type {Record<string, () => Promise<Converter>>} */
const converters = {
  turndown: getTurndownConverter,
  pandoc: getPandocConverter,
};

/**
 * @param {string} name
 * @returns {Promise<Converter>}
 */
export async function getConverter(name) {
  const factory = converters[name];
  if (!factory) {
    const available = Object.keys(converters).join(', ');
    throw new Error(`Unknown converter: ${name}. Available converters: ${available}`);
  }
  return factory();
}
