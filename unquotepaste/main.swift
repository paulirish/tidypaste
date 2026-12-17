import AppKit
import Foundation
import JavaScriptCore

enum UnquoteError: LocalizedError {
    case emptyClipboard
    case noBlockquote
    case emptyBlockquote
    case invalidInput(String)
    case missingResource(String)
    case htmlRenderFailed(String)
    case pasteboardWriteFailed

    var errorDescription: String? {
        switch self {
        case .emptyClipboard:
            return "No content found in clipboard."
        case .noBlockquote:
            return "No blockquote found in clipboard."
        case .emptyBlockquote:
            return "No content found in blockquote."
        case .invalidInput(let msg), .missingResource(let msg), .htmlRenderFailed(let msg):
            return msg
        case .pasteboardWriteFailed:
            return "Failed to write updated content to clipboard."
        }
    }
}

private struct Segment {
    let isQuote: Bool
    var lines: [String]
}

private func skipUpToThreeSpaces(_ line: String) -> String.Index {
    var idx = line.startIndex
    var spaces = 0
    while idx < line.endIndex && line[idx] == " " && spaces < 3 {
        idx = line.index(after: idx)
        spaces += 1
    }
    return idx
}

private func countRepeated(_ char: Character, in line: String, from start: String.Index) -> (count: Int, end: String.Index) {
    var idx = start
    var count = 0
    while idx < line.endIndex && line[idx] == char {
        idx = line.index(after: idx)
        count += 1
    }
    return (count, idx)
}

private func stripBlockquotePrefix(_ line: String) -> String? {
    var idx = skipUpToThreeSpaces(line)
    guard idx < line.endIndex && line[idx] == ">" else {
        return nil
    }
    idx = line.index(after: idx)
    if idx < line.endIndex && line[idx] == " " {
        idx = line.index(after: idx)
    }
    return String(line[idx...])
}

private func openingFence(_ line: String) -> (char: Character, count: Int)? {
    let start = skipUpToThreeSpaces(line)
    guard start < line.endIndex, line[start] == "`" || line[start] == "~" else {
        return nil
    }
    let fenceChar = line[start]
    let (count, end) = countRepeated(fenceChar, in: line, from: start)
    guard count >= 3 else {
        return nil
    }
    if fenceChar == "`", line[end...].contains("`") {
        return nil
    }
    return (fenceChar, count)
}

private func isClosingFence(_ line: String, char: Character, minCount: Int) -> Bool {
    let start = skipUpToThreeSpaces(line)
    let (count, end) = countRepeated(char, in: line, from: start)
    guard count >= minCount else {
        return false
    }
    return line[end...].allSatisfy { $0 == " " || $0 == "\t" }
}

private func trimBlankEdgeLines(_ lines: [String]) -> [String] {
    guard let first = lines.firstIndex(where: { !$0.trimmingCharacters(in: .whitespaces).isEmpty }),
          let last = lines.lastIndex(where: { !$0.trimmingCharacters(in: .whitespaces).isEmpty }) else {
        return []
    }
    return Array(lines[first...last])
}

/// Extracts or unquotes Markdown blockquotes.
/// - 1 blockquote: extracts only that blockquote with leading `> ` removed.
/// - 2+ blockquotes: keeps surrounding text, removes `> `, and separates blocks with `---`.
func unquoteMarkdown(_ input: String) throws -> String {
    let normalized = input
        .replacingOccurrences(of: "\r\n", with: "\n")
        .replacingOccurrences(of: "\r", with: "\n")
    if normalized.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
        throw UnquoteError.emptyClipboard
    }

    let lines = normalized.components(separatedBy: "\n")
    var rawSegments: [Segment] = []
    var activeFence: (char: Character, count: Int)?

    func appendLine(isQuote: Bool, _ line: String) {
        if let last = rawSegments.last, last.isQuote == isQuote {
            rawSegments[rawSegments.count - 1].lines.append(line)
        } else {
            rawSegments.append(Segment(isQuote: isQuote, lines: [line]))
        }
    }

    for line in lines {
        if let fence = activeFence {
            appendLine(isQuote: false, line)
            if isClosingFence(line, char: fence.char, minCount: fence.count) {
                activeFence = nil
            }
            continue
        }

        if let unquoted = stripBlockquotePrefix(line) {
            appendLine(isQuote: true, unquoted)
            continue
        }

        if let fence = openingFence(line) {
            activeFence = fence
        }
        appendLine(isQuote: false, line)
    }

    // Keep multi-paragraph blockquotes intact when blank lines between `> ` runs omit `>`.
    var segments: [Segment] = []
    var i = 0
    while i < rawSegments.count {
        let seg = rawSegments[i]
        if !seg.isQuote,
           let prev = segments.last, prev.isQuote,
           i + 1 < rawSegments.count, rawSegments[i + 1].isQuote,
           seg.lines.allSatisfy({ $0.trimmingCharacters(in: .whitespaces).isEmpty }) {
            segments[segments.count - 1].lines.append(contentsOf: seg.lines)
            segments[segments.count - 1].lines.append(contentsOf: rawSegments[i + 1].lines)
            i += 2
            continue
        }
        segments.append(seg)
        i += 1
    }

    let quoteSegments = segments.filter { $0.isQuote }
    guard !quoteSegments.isEmpty else {
        throw UnquoteError.noBlockquote
    }

    if quoteSegments.count == 1 {
        let trimmed = trimBlankEdgeLines(quoteSegments[0].lines)
        guard !trimmed.isEmpty else {
            throw UnquoteError.emptyBlockquote
        }
        return trimmed.joined(separator: "\n")
    }

    let formattedBlocks = segments.compactMap { seg -> String? in
        let trimmed = trimBlankEdgeLines(seg.lines)
        return trimmed.isEmpty ? nil : trimmed.joined(separator: "\n")
    }
    guard !formattedBlocks.isEmpty else {
        throw UnquoteError.emptyBlockquote
    }
    return formattedBlocks.joined(separator: "\n\n---\n\n")
}

private func findMarkedScriptURL() throws -> URL {
    if let bundled = Bundle.main.url(forResource: "marked", withExtension: "js") {
        return bundled
    }
    let exeDir = URL(fileURLWithPath: CommandLine.arguments[0]).resolvingSymlinksInPath().deletingLastPathComponent()
    let candidates = [
        exeDir.appendingPathComponent("../Resources/marked.js").standardizedFileURL,
        URL(fileURLWithPath: FileManager.default.currentDirectoryPath)
            .appendingPathComponent("node_modules/marked/lib/marked.umd.js"),
    ]
    for url in candidates where FileManager.default.isReadableFile(atPath: url.path) {
        return url
    }
    throw UnquoteError.missingResource("Cannot find bundled marked.js inside the application bundle.")
}

private func renderMarkdownHTML(_ markdown: String) throws -> String {
    let scriptURL = try findMarkedScriptURL()
    let scriptSource = try String(contentsOf: scriptURL, encoding: .utf8)

    guard let ctx = JSContext() else {
        throw UnquoteError.htmlRenderFailed("Failed to initialize JavaScriptCore context.")
    }
    var jsException: String?
    ctx.exceptionHandler = { _, exc in
        jsException = exc?.toString() ?? "Unknown JavaScript error"
    }

    ctx.evaluateScript(scriptSource)
    if let jsException {
        throw UnquoteError.htmlRenderFailed("Failed to load marked.js: \(jsException)")
    }

    guard let markedObj = ctx.objectForKeyedSubscript("marked"),
          let parseFn = markedObj.objectForKeyedSubscript("parse") else {
        throw UnquoteError.htmlRenderFailed("marked.parse is unavailable.")
    }

    let result = parseFn.call(withArguments: [markdown])
    if let jsException {
        throw UnquoteError.htmlRenderFailed("Markdown conversion failed: \(jsException)")
    }
    guard let result, !result.isUndefined, !result.isNull, let html = result.toString() else {
        throw UnquoteError.htmlRenderFailed("marked.parse returned an invalid result.")
    }
    return html
}

private func showError(_ title: String, _ message: String) {
    let line = "\(title): \(message)\n"
    FileHandle.standardError.write(Data(line.utf8))
    if ProcessInfo.processInfo.environment["MP_NO_DIALOG"] != nil {
        return
    }

    NSApplication.shared.setActivationPolicy(.accessory)
    NSApplication.shared.activate(ignoringOtherApps: true)

    let alert = NSAlert()
    alert.alertStyle = .critical
    alert.messageText = title
    alert.informativeText = message
    alert.addButton(withTitle: "OK")
    alert.runModal()
}

private func pasteboardFromArgs(_ args: [String]) throws -> NSPasteboard {
    guard let idx = args.firstIndex(of: "--pasteboard") else {
        return .general
    }
    guard idx + 1 < args.count, !args[idx + 1].isEmpty else {
        throw UnquoteError.invalidInput("Missing pasteboard name after --pasteboard.")
    }
    return NSPasteboard(name: NSPasteboard.Name(args[idx + 1]))
}

private func runStdio() throws {
    let inputData = FileHandle.standardInput.readDataToEndOfFile()
    guard let obj = try JSONSerialization.jsonObject(with: inputData) as? [String: Any],
          let text = obj["text"] as? String else {
        throw UnquoteError.invalidInput("Expected JSON payload with a \"text\" string.")
    }
    let markdown = try unquoteMarkdown(text)
    let html = try renderMarkdownHTML(markdown)
    let outData = try JSONSerialization.data(withJSONObject: ["markdown": markdown, "html": html])
    FileHandle.standardOutput.write(outData)
}

private func runPasteboard(_ args: [String]) throws {
    let pb = try pasteboardFromArgs(args)
    guard let rawText = pb.string(forType: .string) else {
        throw UnquoteError.emptyClipboard
    }

    let markdown = try unquoteMarkdown(rawText)
    let html = try renderMarkdownHTML(markdown)

    let item = NSPasteboardItem()
    item.setString(html, forType: .html)
    item.setString(markdown, forType: .string)
    pb.clearContents()
    guard pb.writeObjects([item]) else {
        throw UnquoteError.pasteboardWriteFailed
    }
}

signal(SIGPIPE, SIG_IGN)
let args = Array(CommandLine.arguments.dropFirst())
let stdioMode = args.contains("--stdio")

do {
    if stdioMode {
        try runStdio()
    } else {
        try runPasteboard(args)
    }
} catch {
    let msg = error.localizedDescription
    if stdioMode {
        FileHandle.standardError.write(Data("\(msg)\n".utf8))
    } else {
        showError("UnquotePaste Error", msg)
    }
    exit(1)
}
