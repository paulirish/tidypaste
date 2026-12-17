import AppKit
import Foundation
import JavaScriptCore

private struct AppError: LocalizedError {
    let errorDescription: String?
    init(_ message: String) { self.errorDescription = message }
}

private func showError(_ title: String, _ message: String) {
    FileHandle.standardError.write(Data("\(title): \(message)\n".utf8))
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

private func run() throws {
    if let badArg = CommandLine.arguments.dropFirst().first(where: { !$0.hasPrefix("-psn_") }) {
        throw AppError("Unexpected argument: \(badArg)")
    }

    let env = ProcessInfo.processInfo.environment
    let pb: NSPasteboard
    if let pbName = env["UNQUOTE_PASTEBOARD"] {
        guard !pbName.isEmpty else {
            throw AppError("UNQUOTE_PASTEBOARD cannot be empty.")
        }
        pb = NSPasteboard(name: NSPasteboard.Name(pbName))
    } else {
        pb = .general
    }
    guard let rawText = pb.string(forType: .string) else {
        throw AppError("No content found in clipboard.")
    }

    guard let scriptURL = Bundle.main.url(forResource: "unquote", withExtension: "js") else {
        throw AppError("Cannot find bundled unquote.js inside the application bundle.")
    }
    let scriptSource = try String(contentsOf: scriptURL, encoding: .utf8)

    guard let ctx = JSContext() else {
        throw AppError("Failed to initialize JavaScriptCore context.")
    }
    var jsException: String?
    ctx.exceptionHandler = { _, exc in
        if let msg = exc?.objectForKeyedSubscript("message"), msg.isString {
            jsException = msg.toString()
        } else {
            jsException = exc?.toString() ?? "Unknown JavaScript error"
        }
    }

    ctx.evaluateScript(scriptSource)
    if let jsException {
        throw AppError("Failed to load unquote.js: \(jsException)")
    }

    guard let nsObj = ctx.objectForKeyedSubscript("UnquotePaste"),
          !nsObj.isUndefined, !nsObj.isNull,
          let fn = nsObj.objectForKeyedSubscript("unquoteAndRender"),
          !fn.isUndefined, !fn.isNull, fn.isObject else {
        throw AppError("UnquotePaste.unquoteAndRender is unavailable.")
    }

    let res = fn.call(withArguments: [rawText])
    if let jsException {
        throw AppError(jsException)
    }

    guard let res, !res.isUndefined, !res.isNull,
          let mdVal = res.objectForKeyedSubscript("markdown"), mdVal.isString,
          let htmlVal = res.objectForKeyedSubscript("html"), htmlVal.isString,
          let markdown = mdVal.toString(),
          let html = htmlVal.toString() else {
        throw AppError("Invalid result from UnquotePaste.unquoteAndRender.")
    }

    let item = NSPasteboardItem()
    item.setString(html, forType: .html)
    item.setString(markdown, forType: .string)
    pb.clearContents()
    guard pb.writeObjects([item]) else {
        throw AppError("Failed to write updated content to clipboard.")
    }
}

do {
    try run()
} catch {
    showError("UnquotePaste Error", error.localizedDescription)
    exit(1)
}
