/**
 * cleaner.js
 * Implements HTML cleaning logic similar to paste-html-subset.
 */

// Environment detection and DOM setup
/** @type {(html: string) => Document} */
let parseHTMLGlobal;
/** @type {Document} */
let documentGlobal;
/** @type {typeof Node} */
let NodeGlobal;

if (typeof window !== 'undefined') {
  parseHTMLGlobal = html => {
    const parser = new DOMParser();
    return parser.parseFromString(html, 'text/html');
  };
  documentGlobal = window.document;
  NodeGlobal = window.Node;
} else {
  // We are in Node.js
  const {parseHTML} = await import('linkedom');
  parseHTMLGlobal = html => {
    const fullHtml = `<!DOCTYPE html><html><body>${html}</body></html>`;
    return /** @type {Document} */ (parseHTML(fullHtml).document);
  };
  const linkedom = parseHTML('<html><body></body></html>');
  documentGlobal = /** @type {Document} */ (linkedom.document);
  NodeGlobal = /** @type {typeof Node} */ (linkedom.Node);
}

const ALLOWED_TAGS = [
  'P',
  'STRONG',
  'B',
  'EM',
  'I',
  'BLOCKQUOTE',
  'CODE',
  'PRE',
  'A',
  'H1',
  'H2',
  'H3',
  'H4',
  'H5',
  'H6',
  'UL',
  'OL',
  'LI',
  'DL',
  'DT',
  'DD',
  'BR',
  'HR',
  'TABLE',
  'THEAD',
  'TBODY',
  'TR',
  'TH',
  'TD',
];

/** @type {Record<string, string[]>} */
const ALLOWED_ATTRIBUTES = {
  A: ['href', 'title', 'target'],
  IMG: ['src', 'alt', 'title', 'width', 'height'],
  TH: ['align', 'colspan', 'rowspan'],
  TD: ['align', 'colspan', 'rowspan'],
  OL: ['start'],
  CODE: ['class'],
};

/**
 * Normalizes DOM tree by wrapping bare pre childNodes in code tags, hoisting links out of code tags,
 * and merging adjacent inline formatting.
 * @param {HTMLElement} root
 */
function normalizeTree(root) {
  // 1. Wrap childNodes of bare <pre> without <code> so Turndown's built-in fencedCodeBlock rule handles it
  const preElements = Array.from(root.querySelectorAll('pre'));
  for (const pre of preElements) {
    if (!pre.querySelector('code')) {
      const code = documentGlobal.createElement('code');
      const preClass = pre.getAttribute('class');
      if (preClass) code.setAttribute('class', preClass);
      while (pre.firstChild) {
        code.appendChild(pre.firstChild);
      }
      pre.appendChild(code);
    }
  }

  // 2. Hoist links out of code tags: <code><a href="...">text</a></code> -> <a href="..."><code>text</code></a>
  const codeLinks = Array.from(root.querySelectorAll('code > a'));
  for (const a of codeLinks) {
    const code = a.parentElement;
    if (!code || !code.parentElement) continue;
    if (code.textContent?.trim() === a.textContent?.trim()) {
      const parent = code.parentElement;
      const newA = a.cloneNode(false);
      const newCode = code.cloneNode(false);
      while (a.firstChild) {
        newCode.appendChild(a.firstChild);
      }
      newA.appendChild(newCode);
      parent.replaceChild(newA, code);
    }
  }

  // 2. Merge adjacent identical/compatible inline formatting tags (<b>foo</b><b>bar</b> -> <b>foobar</b>)
  const isBold = (/** @type {string} */ tag) => tag === 'B' || tag === 'STRONG';
  const isItalic = (/** @type {string} */ tag) => tag === 'I' || tag === 'EM';
  const inlineTags = new Set(['B', 'STRONG', 'I', 'EM', 'U', 'S', 'DEL', 'CODE']);

  const elements = Array.from(root.querySelectorAll('*'));
  for (const el of elements) {
    if (!el.parentNode) continue;
    const tag = el.tagName.toUpperCase();
    if (!inlineTags.has(tag)) continue;

    let next = el.nextSibling;
    while (next && next.nodeType === NodeGlobal.TEXT_NODE && next.textContent === '') {
      next = next.nextSibling;
    }

    while (next && next.nodeType === NodeGlobal.ELEMENT_NODE) {
      const nextEl = /** @type {HTMLElement} */ (next);
      const nextTag = nextEl.tagName.toUpperCase();
      const shouldMerge =
        tag === nextTag ||
        (isBold(tag) && isBold(nextTag)) ||
        (isItalic(tag) && isItalic(nextTag));

      if (!shouldMerge) break;

      while (nextEl.firstChild) {
        el.appendChild(nextEl.firstChild);
      }
      const toRemove = nextEl;
      next = nextEl.nextSibling;
      toRemove.remove();
      while (next && next.nodeType === NodeGlobal.TEXT_NODE && next.textContent === '') {
        next = next.nextSibling;
      }
    }
  }
}

/**
 * @param {string} html
 * @returns {string}
 */
export function cleanHTML(html) {
  const doc = parseHTMLGlobal(html);
  const sourceBody = doc.body;
  if (!sourceBody) {
    return '';
  }

  // Create a new document for the cleaned output
  /** @type {HTMLElement} */
  let targetBody;
  if (documentGlobal.implementation && documentGlobal.implementation.createHTMLDocument) {
    const cleanDoc = documentGlobal.implementation.createHTMLDocument('clean');
    targetBody = cleanDoc.body;
  } else {
    // Fallback for linkedom or other environments
    targetBody = documentGlobal.createElement('body');
  }

  // Process the input body
  processNode(sourceBody, targetBody);

  normalizeTree(targetBody);

  return targetBody.innerHTML;
}

/**
 * @param {Node} sourceNode
 * @param {Node} targetParent
 */
function processNode(sourceNode, targetParent) {
  // Handle text nodes
  if (sourceNode.nodeType === NodeGlobal.TEXT_NODE) {
    if (sourceNode.textContent) {
      const targetTag = 'tagName' in targetParent ? /** @type {HTMLElement} */ (targetParent).tagName.toUpperCase() : '';
      if (['TABLE', 'THEAD', 'TBODY', 'TFOOT', 'TR'].includes(targetTag) && !sourceNode.textContent.trim()) {
        return;
      }
      targetParent.appendChild(documentGlobal.createTextNode(sourceNode.textContent));
    }
    return;
  }

  // Handle element nodes
  if (sourceNode.nodeType === NodeGlobal.ELEMENT_NODE) {
    const sourceElement = /** @type {HTMLElement} */ (sourceNode);
    const tagName = sourceElement.tagName.toUpperCase();

    // Keep math elements and strip their children
    if (sourceElement.hasAttribute('data-math')) {
      const mathData = sourceElement.getAttribute('data-math') || '';
      const newElement = documentGlobal.createElement(tagName);
      newElement.setAttribute('data-math', mathData);
      if (sourceElement.hasAttribute('class')) {
        newElement.setAttribute('class', sourceElement.getAttribute('class') || '');
      }
      newElement.appendChild(documentGlobal.createTextNode(mathData));
      targetParent.appendChild(newElement);
      return;
    }

    // MDN specific cleaning: remove copy button and play links
    if (sourceElement.classList && sourceElement.classList.contains('mdn-copy-button')) {
      return;
    }

    const href = sourceElement.getAttribute('href');
    if (tagName === 'A' && href && href.startsWith('https://developer.mozilla.org/en-US/play')) {
      return;
    }

    if (ALLOWED_TAGS.includes(tagName)) {
      // Special case: B or STRONG with font-weight: normal should be unwrapped
      if (tagName === 'B' || tagName === 'STRONG') {
        const style = sourceElement.getAttribute('style') || '';
        if (/font-weight\s*:\s*(normal|400|lighter)/i.test(style)) {
          Array.from(sourceElement.childNodes).forEach(child => {
            processNode(child, targetParent);
          });
          return;
        }
      }

      // Special case: I or EM with font-style: normal should be unwrapped
      if (tagName === 'I' || tagName === 'EM') {
        const style = sourceElement.getAttribute('style') || '';
        if (/font-style\s*:\s*normal/i.test(style)) {
          Array.from(sourceElement.childNodes).forEach(child => {
            processNode(child, targetParent);
          });
          return;
        }
      }

      // Special case: UL/OL without LI children (often a bug in clipboard content)
      // This tweak should only happen when this element is the FIRST element in the received DOM.
      if (tagName === 'UL' || tagName === 'OL') {
        const parent = sourceElement.parentNode;
        const isFirstElementInBody =
          parent &&
          'tagName' in parent &&
          /** @type {HTMLElement} */ (parent).tagName === 'BODY' &&
          Array.from(/** @type {HTMLElement} */ (parent).children).find(c => !['META', 'STYLE'].includes(c.tagName.toUpperCase())) === sourceElement;

        if (isFirstElementInBody) {
          const hasLiChild = Array.from(sourceElement.childNodes).some(
            child => child.nodeType === NodeGlobal.ELEMENT_NODE && 'tagName' in child && /** @type {HTMLElement} */ (child).tagName.toUpperCase() === 'LI'
          );
          if (!hasLiChild) {
            // Unwrap: process children directly into targetParent
            Array.from(sourceElement.childNodes).forEach(child => {
              processNode(child, targetParent);
            });
            return;
          }
        }
      }

      const newElement = documentGlobal.createElement(tagName);

      // Copy allowed attributes
      const allowedAttrs = ALLOWED_ATTRIBUTES[tagName];
      if (allowedAttrs) {
        allowedAttrs.forEach(attr => {
          if (sourceElement.hasAttribute(attr)) {
            newElement.setAttribute(attr, sourceElement.getAttribute(attr) || '');
          }
        });
      }

      targetParent.appendChild(newElement);

      // Process children
      Array.from(sourceElement.childNodes).forEach(child => {
        processNode(child, newElement);
      });
    } else {
      const DANGEROUS_TAGS = ['SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'EMBED', 'LINK', 'META'];

      if (!DANGEROUS_TAGS.includes(tagName) || tagName === 'BODY' || tagName === 'HTML') {
        // Unwrap safe-ish tags (like div, span, body, html)
        Array.from(sourceElement.childNodes).forEach(child => {
          processNode(child, targetParent);
        });
      }
    }
  }
}

/**
 * @param {string} html
 * @returns {string}
 */
export function removeStyleAttributes(html) {
  const doc = parseHTMLGlobal(html);
  const body = doc.body;
  if (!body) {
    return '';
  }

  // Strip dangerous tags even when "Clean HTML" is off
  const DANGEROUS_TAGS = ['SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'EMBED', 'LINK', 'META'];
  DANGEROUS_TAGS.forEach(tag => {
    const elements = body.querySelectorAll(tag);
    for (let i = 0; i < elements.length; i++) {
      elements[i].remove();
    }
  });

  const allElements = body.querySelectorAll('*');
  for (let i = 0; i < allElements.length; i++) {
    allElements[i].removeAttribute('style');
  }
  normalizeTree(body);
  return body.innerHTML;
}
