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

  // Convert bare <pre> without <code> (and <pre><code>) into fenced code blocks
  turndownService.addRule('fencedCodeBlock', {
    filter: function (/** @type {HTMLElement} */ node, options) {
      return options.codeBlockStyle === 'fenced' && node.nodeName.toUpperCase() === 'PRE';
    },
    replacement: function (/** @type {string} */ _content, /** @type {HTMLElement} */ node, options) {
      const codeNode = node.querySelector ? node.querySelector('code') : null;
      const className = (codeNode ? codeNode.getAttribute('class') : node.getAttribute('class')) || '';
      const language = (className.match(/language-(\S+)/) || [null, ''])[1];
      const code = codeNode ? codeNode.textContent || '' : node.textContent || '';
      const fenceChar = (options.fence && options.fence.charAt(0)) || '`';
      let fenceSize = 3;
      const fenceInCodeRegex = new RegExp('^' + fenceChar + '{3,}', 'gm');
      let match;
      while ((match = fenceInCodeRegex.exec(code))) {
        if (match[0].length >= fenceSize) {
          fenceSize = match[0].length + 1;
        }
      }
      const fence = fenceChar.repeat(fenceSize);
      return '\n\n' + fence + language + '\n' + code.replace(/\n$/, '') + '\n' + fence + '\n\n';
    },
  });

  // Handle <code><a href="...">...</a></code> so link remains clickable
  turndownService.addRule('codeWithLink', {
    filter: function (/** @type {HTMLElement} */ node) {
      const isCodeBlock = node.parentNode && node.parentNode.nodeName.toUpperCase() === 'PRE';
      return node.nodeName.toUpperCase() === 'CODE' && !isCodeBlock && !!(node.querySelector && node.querySelector('a'));
    },
    replacement: function (/** @type {string} */ content, /** @type {HTMLElement} */ node) {
      const a = node.querySelector ? node.querySelector('a') : null;
      if (!a) return content;
      const href = a.getAttribute('href') || '';
      const title = a.getAttribute('title');
      const titlePart = title ? ` "${title}"` : '';
      const codeText = (a.textContent || '').replace(/\r?\n|\r/g, ' ');
      const extraSpace = /^`|^ .*?[^ ].* $|`$/.test(codeText) ? ' ' : '';
      let delimiter = '`';
      /** @type {string[]} */
      const matches = codeText.match(/`+/gm) || [];
      while (matches.includes(delimiter)) delimiter += '`';
      const formattedCode = delimiter + extraSpace + codeText + extraSpace + delimiter;
      return `[${formattedCode}](${href}${titlePart})`;
    },
  });

  // Handle Definition Lists (<dl><dt><dd>): keep dt and dd coupled via hard line break
  turndownService.addRule('definitionTerm', {
    filter: 'dt',
    replacement: function (/** @type {string} */ content) {
      const trimmed = content.trim();
      return trimmed ? '\n\n' + trimmed + '  \n' : '';
    },
  });

  turndownService.addRule('definitionDescription', {
    filter: 'dd',
    replacement: function (/** @type {string} */ content) {
      const trimmed = content.trim();
      return trimmed ? trimmed + '\n\n' : '';
    },
  });

  turndownService.addRule('definitionList', {
    filter: 'dl',
    replacement: function (/** @type {string} */ content) {
      return '\n\n' + content.trim().replace(/\n{3,}/g, '\n\n') + '\n\n';
    },
  });

  // Enhanced Table Rules: escape |, handle <br>/newlines, handle colspan and td-only tables
  /**
   * @param {Node} tr
   * @returns {HTMLElement[]}
   */
  function getRowCells(tr) {
    return /** @type {HTMLElement[]} */ (
      Array.from(tr.childNodes).filter(
        (n) => n.nodeType === 1 && (n.nodeName.toUpperCase() === 'TH' || n.nodeName.toUpperCase() === 'TD')
      )
    );
  }

  /**
   * @param {Node} tr
   * @returns {boolean}
   */
  function isHeadingRow(tr) {
    if (!tr || !tr.parentNode) return false;
    const parentNode = tr.parentNode;
    if (parentNode.nodeName.toUpperCase() === 'THEAD') return true;
    const cells = getRowCells(tr);
    if (cells.length === 0) return false;
    const allTh = cells.every((n) => n.nodeName.toUpperCase() === 'TH');
    if (allTh) {
      const el = /** @type {HTMLElement} */ (tr);
      const table = el.closest ? el.closest('table') : null;
      if (table) {
        const rows = Array.from(table.querySelectorAll('tr'));
        return rows[0] === tr;
      }
      return true;
    }
    return false;
  }

  /**
   * @param {HTMLElement} table
   * @returns {boolean}
   */
  function tableHasHeading(table) {
    const rows = Array.from(table.querySelectorAll('tr'));
    return rows.length > 0 && isHeadingRow(rows[0]);
  }

  /** @type {Record<string, string>} */
  const alignMap = {left: ':--', right: '--:', center: ':-:'};

  turndownService.addRule('tableCell', {
    filter: ['th', 'td'],
    replacement: function (content, node) {
      const el = /** @type {HTMLElement} */ (node);
      const parent = el.parentNode;
      if (!parent) return content;
      const cells = getRowCells(parent);
      const index = cells.indexOf(el);
      const prefix = index === 0 ? '| ' : ' ';

      // Clean cell content: escape | and convert newlines to <br>
      const cleanContent = content
        .trim()
        .replace(/(?<!\\)\|/g, '\\|')
        .replace(/\n{2,}/g, '<br><br>')
        .replace(/\s*\n\s*/g, '<br>');

      const colspan = parseInt(el.getAttribute('colspan') || '1', 10);
      const span = isNaN(colspan) || colspan < 1 ? 1 : colspan;
      const suffix = ' |' + ' |'.repeat(span - 1);
      return prefix + cleanContent + suffix;
    },
  });

  turndownService.addRule('tableRow', {
    filter: 'tr',
    replacement: function (content, node) {
      let borderCells = '';
      const isHeader = isHeadingRow(node);

      if (isHeader) {
        const cells = getRowCells(node);
        for (let i = 0; i < cells.length; i++) {
          const c = cells[i];
          let border = '---';
          let align = (c.getAttribute('align') || '').toLowerCase();
          if (!align && c.getAttribute('style')) {
            const m = c.getAttribute('style')?.match(/text-align:\s*(left|right|center)/i);
            if (m) align = m[1].toLowerCase();
          }
          if (align && align in alignMap) border = alignMap[align];
          const colspan = parseInt(c.getAttribute('colspan') || '1', 10);
          const span = isNaN(colspan) || colspan < 1 ? 1 : colspan;
          for (let s = 0; s < span; s++) {
            borderCells += (i === 0 && s === 0 ? '| ' : ' ') + border + ' |';
          }
        }
      }

      // Handle tables without any heading row (synthesize empty header on first row)
      const el = /** @type {HTMLElement} */ (node);
      const table = el.closest ? el.closest('table') : null;
      let leadingEmptyHeader = '';
      if (table && !tableHasHeading(table)) {
        const rows = Array.from(table.querySelectorAll('tr'));
        if (rows[0] === node) {
          const cells = getRowCells(node);
          let headerRow = '';
          let synthBorder = '';
          let totalCols = 0;
          for (let i = 0; i < cells.length; i++) {
            const colspan = parseInt(cells[i].getAttribute('colspan') || '1', 10);
            totalCols += isNaN(colspan) || colspan < 1 ? 1 : colspan;
          }
          for (let c = 0; c < totalCols; c++) {
            headerRow += (c === 0 ? '| ' : ' ') + ' |';
            synthBorder += (c === 0 ? '| ' : ' ') + '--- |';
          }
          leadingEmptyHeader = headerRow + '\n' + synthBorder + '\n';
        }
      }

      return '\n' + leadingEmptyHeader + content + (borderCells ? '\n' + borderCells : '');
    },
  });

  turndownService.addRule('table', {
    filter: 'table',
    replacement: function (content) {
      content = content.replace(/\n{2,}/g, '\n');
      return '\n\n' + content.trim() + '\n\n';
    },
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
    convert: (/** @type {string} */ html) => {
      let markdown = turndownService.turndown(html);
      markdown = markdown.replace(/\*\*([^\n*]+)\*\*\*\*([^\n*]+)\*\*/g, '**$1$2**');
      return markdown;
    },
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
