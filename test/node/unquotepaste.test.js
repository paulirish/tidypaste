import {after, before, describe, test} from 'node:test';
import assert from 'node:assert';
import {execFileSync, execSync, spawnSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

import {unquoteAndRender} from '../../unquotepaste/unquote.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '../..');
const APP_DIR = path.join(REPO_ROOT, 'dist/UnquotePaste.app');
const APP_BIN = path.join(APP_DIR, 'Contents/MacOS/UnquotePaste');

/**
 * Run a short JXA snippet against a named NSPasteboard without touching the user's clipboard.
 * @param {string} pbName
 * @param {string} body
 * @param {string} [arg]
 * @returns {string}
 */
function runNamedPasteboardJxa(pbName, body, arg = '') {
  const script = `
ObjC.import("AppKit");
function run(argv) {
  const pb = $.NSPasteboard.pasteboardWithName(argv[0]);
  const arg = argv[1] || "";
  ${body}
}
`;
  return execFileSync('osascript', ['-l', 'JavaScript', '-', pbName, arg], {
    input: script,
    encoding: 'utf8',
  }).trim();
}

describe('unquoteAndRender', () => {
  test('extracts a single blockquote from surrounding agent chatter and renders HTML', () => {
    const input = [
      'Analyzed paul-casual.md:L1-134',
      '',
      "Here's a casual draft for [crrev/c/8398087](https://chromium-review.googlesource.com/c/devtools/devtools-frontend/+/8398087) (or chat):",
      '',
      '> super belated reply here.. finally looked into why these acted weird back in sept:',
      '>',
      '> 1) devtools-ci was just a thin pointer. depot_tools deleted `luci_triage.py`.',
      '>',
      '> 2) gerrit-cli came from chromium/agents — way better than `gerrit_client.py` anyway.',
      '',
      'Want me to post this as a comment on crrev.com/c/8398087?',
    ].join('\n');

    const res = unquoteAndRender(input);
    assert.strictEqual(
      res.markdown,
      [
        'super belated reply here.. finally looked into why these acted weird back in sept:',
        '',
        '1) devtools-ci was just a thin pointer. depot_tools deleted `luci_triage.py`.',
        '',
        '2) gerrit-cli came from chromium/agents — way better than `gerrit_client.py` anyway.',
      ].join('\n')
    );
    assert.strictEqual(res.html.includes('<p>super belated reply here..'), true);
    assert.strictEqual(res.html.includes('<code>luci_triage.py</code>'), true);
    assert.strictEqual(res.html.includes('Analyzed'), false);
    assert.strictEqual(res.html.includes('Want me to post'), false);
    assert.strictEqual(res.html.includes('<blockquote>'), false);
  });

  test('handles standalone, multi-paragraph, nested, indented-code, tab-after-quote, and lazy-continuation quotes', () => {
    const multiPara = unquoteAndRender('> First paragraph\n\n> Second paragraph');
    assert.strictEqual(multiPara.markdown, 'First paragraph\n\nSecond paragraph');
    assert.strictEqual(multiPara.html.includes('<hr>'), false);

    const nestedAndCode = unquoteAndRender('> Outer line\n>\n>     let x = 1\n>\n> > Inner quote');
    assert.strictEqual(nestedAndCode.markdown, 'Outer line\n\n    let x = 1\n\n> Inner quote');
    assert.strictEqual(nestedAndCode.html.includes('<pre><code>let x = 1'), true);
    assert.strictEqual(nestedAndCode.html.includes('<blockquote>'), true);

    const tabbed = unquoteAndRender('>\tTab line');
    assert.strictEqual(tabbed.html.includes('<pre><code>'), false);
    assert.strictEqual(tabbed.html.includes('<p>'), true);

    const lazy = unquoteAndRender('> First line\nlazy continuation');
    assert.strictEqual(lazy.markdown, 'First line\nlazy continuation');
  });

  test('ignores > lines inside fenced code blocks, HTML comments, and NBSP blank lines', () => {
    const fencedAndComment = [
      'Log output:',
      '',
      '```bash',
      '> console prompt inside fence',
      '```',
      '',
      '<!--',
      '> commented out quote',
      '-->',
      '',
      '> Actual draft text — 100° 🎉',
    ].join('\n');

    const res = unquoteAndRender(fencedAndComment);
    assert.strictEqual(res.markdown, 'Actual draft text — 100° 🎉');
    assert.strictEqual(res.html.includes('<p>Actual draft text — 100° 🎉</p>'), true);

    const nbsp = unquoteAndRender('>\u00A0');
    assert.strictEqual(nbsp.markdown, '\u00A0');
  });

  test('drops empty blockquotes before choosing 1 vs 2+ mode and rejects all-empty quotes', () => {
    const mixed = unquoteAndRender('Intro\n\n> Real quote\n\n>\n\nOutro');
    assert.strictEqual(mixed.markdown, 'Real quote');

    assert.throws(() => unquoteAndRender('Intro\n\n>\n\nMiddle\n\n>\n\nOutro'), /No content found in blockquote\./);
    assert.throws(() => unquoteAndRender('>\n>   '), /No content found in blockquote\./);
    assert.throws(() => unquoteAndRender('Just normal text without quotes'), /No blockquote found in clipboard\./);
    assert.throws(() => unquoteAndRender('   \n\t '), /No content found in clipboard\./);
  });

  test('keeps surrounding prose and separates multiple blockquotes with --- without doubling existing HRs', () => {
    const input = ['Intro:', '', '> Quote one', '', 'Middle note:', '', '> Quote two', '', 'Outro.'].join('\n');
    const res = unquoteAndRender(input);
    assert.strictEqual(
      res.markdown,
      ['Intro:', '', '---', '', 'Quote one', '', '---', '', 'Middle note:', '', '---', '', 'Quote two', '', '---', '', 'Outro.'].join('\n')
    );
    assert.strictEqual(res.html.includes('<h2>'), false);
    assert.strictEqual(res.html.match(/<hr>/g)?.length, 4);

    const withExistingHr = unquoteAndRender('> Q1\n\n---\n\n> Q2');
    assert.strictEqual(withExistingHr.markdown, 'Q1\n\n---\n\nQ2');
  });
});

if (os.platform() === 'darwin') {
  describe('UnquotePaste.app bundle', () => {
    const pbName = `com.paulirish.unquotepaste.test.${process.pid}.${Date.now()}`;
    const spotlightEnv = {
      PATH: '/usr/bin:/bin',
      HOME: process.env.HOME,
      USER: process.env.USER,
      MP_NO_DIALOG: '1',
      UNQUOTE_PASTEBOARD: pbName,
    };

    before(() => {
      execSync('./scripts/build-app.sh unquote', {cwd: REPO_ROOT, encoding: 'utf8'});
    });

    after(() => {
      runNamedPasteboardJxa(pbName, 'pb.releaseGlobally;');
    });

    test('builds valid universal signed bundle matching package.json version without Node dependency', () => {
      execSync(`codesign --verify --deep --strict "${APP_DIR}"`, {encoding: 'utf8'});

      const archs = execSync(`lipo -info "${APP_BIN}"`, {encoding: 'utf8'});
      assert.strictEqual(archs.includes('x86_64'), true);
      assert.strictEqual(archs.includes('arm64'), true);

      const linked = execSync(`otool -L "${APP_BIN}"`, {encoding: 'utf8'});
      assert.strictEqual(linked.includes('AppKit.framework'), true);
      assert.strictEqual(linked.includes('JavaScriptCore.framework'), true);
      assert.strictEqual(linked.toLowerCase().includes('node'), false);

      const pkg = JSON.parse(readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8'));
      const plistVersion = execSync(`/usr/libexec/PlistBuddy -c "Print :CFBundleShortVersionString" "${APP_DIR}/Contents/Info.plist"`, {
        encoding: 'utf8',
      }).trim();
      assert.strictEqual(plistVersion, pkg.version);
    });

    test('rewrites pasteboard with plain text and HTML under Spotlight env (no node in PATH)', () => {
      const input = 'Header\n\n> Draft reply with `code` — you’re 100° 🎉\n\nFooter';
      runNamedPasteboardJxa(pbName, 'pb.clearContents; pb.setStringForType(arg, $.NSPasteboardTypeString);', input);
      execFileSync(APP_BIN, [], {env: spotlightEnv, encoding: 'utf8'});

      const result = JSON.parse(
        runNamedPasteboardJxa(
          pbName,
          'return JSON.stringify({text: ObjC.unwrap(pb.stringForType($.NSPasteboardTypeString)) || "", html: ObjC.unwrap(pb.stringForType($.NSPasteboardTypeHTML)) || ""});'
        )
      );
      assert.strictEqual(result.text, 'Draft reply with `code` — you’re 100° 🎉');
      assert.strictEqual(result.html.includes('<p>Draft reply with <code>code</code> — you’re 100° 🎉</p>'), true);
    });

    test('fails fast on unknown CLI flags or non-blockquote input without clobbering pasteboard', () => {
      const sentinel = '> Keep me intact';
      runNamedPasteboardJxa(pbName, 'pb.clearContents; pb.setStringForType(arg, $.NSPasteboardTypeString);', sentinel);

      const badArg = spawnSync(APP_BIN, ['--help'], {env: spotlightEnv, encoding: 'utf8'});
      assert.notStrictEqual(badArg.status, 0);
      assert.strictEqual(badArg.stderr.includes('Unexpected argument: --help'), true);
      assert.strictEqual(runNamedPasteboardJxa(pbName, 'return ObjC.unwrap(pb.stringForType($.NSPasteboardTypeString)) || "";'), sentinel);

      runNamedPasteboardJxa(pbName, 'pb.clearContents; pb.setStringForType(arg, $.NSPasteboardTypeString);', 'No quotes here');
      const noQuote = spawnSync(APP_BIN, [], {env: spotlightEnv, encoding: 'utf8'});
      assert.notStrictEqual(noQuote.status, 0);
      assert.strictEqual(noQuote.stderr.includes('No blockquote found in clipboard.'), true);
      assert.strictEqual(runNamedPasteboardJxa(pbName, 'return ObjC.unwrap(pb.stringForType($.NSPasteboardTypeString)) || "";'), 'No quotes here');
    });
  });
}
