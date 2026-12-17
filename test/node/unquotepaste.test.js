import {describe, test} from 'node:test';
import assert from 'node:assert';
import {execFileSync, execSync, spawnSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '../..');
const APP_DIR = path.join(REPO_ROOT, 'dist/UnquotePaste.app');
const APP_BIN = path.join(APP_DIR, 'Contents/MacOS/UnquotePaste');

/**
 * @param {string} text
 * @returns {{markdown: string, html: string}}
 */
function runUnquoteStdio(text) {
  const raw = execFileSync(APP_BIN, ['--stdio'], {
    input: JSON.stringify({text}),
    encoding: 'utf8',
  });
  return JSON.parse(raw);
}

if (os.platform() === 'darwin') {
  describe('UnquotePaste.app bundle', () => {
    const spotlightEnv = {
      PATH: '/usr/bin:/bin',
      HOME: process.env.HOME,
      USER: process.env.USER,
      MP_NO_DIALOG: '1',
    };

    test('builds valid universal signed bundle matching package.json version without Node dependency', () => {
      execSync('./scripts/build-unquote-app.sh', {cwd: REPO_ROOT, encoding: 'utf8'});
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

      const res = runUnquoteStdio(input);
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

    test('unquotes standalone blockquotes, multi-paragraph gaps, nested quotes, and indented code', () => {
      const multiPara = runUnquoteStdio('> First paragraph\n\n> Second paragraph');
      assert.strictEqual(multiPara.markdown, 'First paragraph\n\nSecond paragraph');
      assert.strictEqual(multiPara.html.includes('<hr>'), false);

      const nestedAndCode = runUnquoteStdio('> Outer line\n>\n>     let x = 1\n>\n> > Inner quote');
      assert.strictEqual(nestedAndCode.markdown, 'Outer line\n\n    let x = 1\n\n> Inner quote');
      assert.strictEqual(nestedAndCode.html.includes('<pre><code>let x = 1'), true);
      assert.strictEqual(nestedAndCode.html.includes('<blockquote>'), true);
    });

    test('ignores > lines inside top-level fenced code blocks when extracting a single blockquote', () => {
      const input = ['Log output:', '', '```bash', '> console prompt inside fence', '```', '', '> Actual draft text — 100° 🎉'].join('\n');

      const res = runUnquoteStdio(input);
      assert.strictEqual(res.markdown, 'Actual draft text — 100° 🎉');
      assert.strictEqual(res.html.includes('<p>Actual draft text — 100° 🎉</p>'), true);
    });

    test('keeps surrounding text and inserts --- separators when multiple blockquotes exist', () => {
      const input = ['Intro:', '', '> Quote one', '', 'Middle note:', '', '> Quote two', '', 'Outro.'].join('\n');

      const res = runUnquoteStdio(input);
      assert.strictEqual(
        res.markdown,
        ['Intro:', '', '---', '', 'Quote one', '', '---', '', 'Middle note:', '', '---', '', 'Quote two', '', '---', '', 'Outro.'].join('\n')
      );
      assert.strictEqual(res.html.includes('<h2>'), false);
      assert.strictEqual(res.html.match(/<hr>/g)?.length, 4);
    });

    test('fails fast with clear errors on empty input or input without blockquotes', () => {
      const noQuote = spawnSync(APP_BIN, ['--stdio'], {
        input: JSON.stringify({text: 'Just normal text without quotes'}),
        encoding: 'utf8',
      });
      assert.notStrictEqual(noQuote.status, 0);
      assert.strictEqual(noQuote.stderr.includes('No blockquote found in clipboard.'), true);

      const empty = spawnSync(APP_BIN, ['--stdio'], {
        input: JSON.stringify({text: '   \n\t '}),
        encoding: 'utf8',
      });
      assert.notStrictEqual(empty.status, 0);
      assert.strictEqual(empty.stderr.includes('No content found in clipboard.'), true);
    });

    test('rewrites named NSPasteboard with plain text and HTML under Spotlight env (no node in PATH)', () => {
      const pbName = `com.paulirish.unquotepaste.test.${process.pid}.${Date.now()}`;
      const swiftScript = `
import AppKit
import Foundation

let pbName = NSPasteboard.Name("${pbName}")
let pb = NSPasteboard(name: pbName)
defer { pb.releaseGlobally() }
pb.clearContents()
let input = "Header\\n\\n> Draft reply with \`code\` — you’re 100°\\n\\nFooter"
pb.setString(input, forType: .string)

let proc = Process()
proc.executableURL = URL(fileURLWithPath: "${APP_BIN.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}")
proc.arguments = ["--pasteboard", "${pbName}"]
proc.environment = ["PATH": "/usr/bin:/bin", "MP_NO_DIALOG": "1"]
try proc.run()
proc.waitUntilExit()
guard proc.terminationStatus == 0 else {
  fputs("App exited with status \\(proc.terminationStatus)\\n", stderr)
  exit(1)
}

let outText = pb.string(forType: .string) ?? ""
let outHtml = pb.string(forType: .html) ?? ""
let json = try JSONSerialization.data(withJSONObject: ["text": outText, "html": outHtml])
FileHandle.standardOutput.write(json)
`;

      const raw = execFileSync('swift', ['-e', swiftScript], {
        env: spotlightEnv,
        encoding: 'utf8',
      });
      const out = JSON.parse(raw);
      assert.strictEqual(out.text, 'Draft reply with `code` — you’re 100°');
      assert.strictEqual(out.html.includes('<p>Draft reply with <code>code</code> — you’re 100°</p>'), true);
    });
  });
} else {
  test('UnquotePaste.app: skipped on non-macOS', () => {
    // Pass
  });
}
