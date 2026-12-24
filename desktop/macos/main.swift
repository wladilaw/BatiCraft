import AppKit
import WebKit
import UniformTypeIdentifiers
import Darwin

// Une seule ressource locale est exécutable. Les dossiers sont gérés par
// BatiCraft dans le stockage WebKit persistant de l'application.
private let smoke = CommandLine.arguments.contains("--smoke-test")

private func finish(_ code: Int32, _ message: String) -> Never {
    let output = code == 0 ? FileHandle.standardOutput : FileHandle.standardError
    output.write(Data((message + "\n").utf8))
    exit(code)
}

@MainActor
private func report(_ message: String) {
    if smoke { finish(1, message) }
    let dialog = NSAlert()
    dialog.messageText = "BatiCraft"
    dialog.informativeText = message
    dialog.addButton(withTitle: "Fermer")
    dialog.runModal()
}

@MainActor
private final class Workshop: NSObject, WKNavigationDelegate, WKUIDelegate, WKDownloadDelegate, NSWindowDelegate {
    let window: NSWindow
    let view: WKWebView
    let resource: URL
    var closeSession: (() -> Void)?
    var openTrial: (() -> Void)?
    private let printKey: String
    private var printView: WKWebView?
    private var printReply: ((String?) -> Void)?
    private var transfers: [ObjectIdentifier: (file: URL, name: String)] = [:]

    init(resource: URL, trial: Bool) {
        self.resource = resource
        let token = UUID().uuidString
        self.printKey = token
        let config = WKWebViewConfiguration()
        config.websiteDataStore = smoke || trial ? .nonPersistent() : .default()
        // L'atelier construit #paper pendant beforeprint et peut effacer son
        // état dès le retour de print(). La capture et l'attente de la réponse
        // sont synchrones pour le document. Aucun fichier n'est lu par ce canal.
        let script = """
        (() => {
          if (location.protocol !== 'file:') return;
          const ask = window.prompt.bind(window);
          window.print = function () {
            window.dispatchEvent(new Event('beforeprint'));
            try {
              const paper = document.getElementById('paper');
              if (paper) ask('\(token)', document.querySelector('style').outerHTML + paper.outerHTML);
            } finally { window.dispatchEvent(new Event('afterprint')); }
          };
        })();
        """
        config.userContentController.addUserScript(WKUserScript(
            source: script, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        let rect = NSRect(x: 0, y: 0, width: 1260, height: 800)
        view = WKWebView(frame: rect, configuration: config)
        window = NSWindow(contentRect: rect, styleMask: [.titled, .closable, .miniaturizable, .resizable],
                          backing: .buffered, defer: false)
        super.init()
        window.isReleasedWhenClosed = false
        window.delegate = self
        window.title = trial ? "BatiCraft · Essai privé" : "BatiCraft"
        window.contentMinSize = NSSize(width: 720, height: 500)
        window.contentView = view
        view.navigationDelegate = self
        view.uiDelegate = self
        if let frame = window.screen?.visibleFrame {
            let size = window.frame.size
            window.setFrame(NSRect(x: frame.minX, y: frame.minY, width: min(size.width, frame.width),
                                   height: min(size.height, frame.height)), display: false)
        }
        window.center()
        if !trial && !smoke { window.setFrameAutosaveName("BatiCraft.atelier") }
    }

    func start(trial: Bool) {
        var url = URLComponents(url: resource, resolvingAgainstBaseURL: false)!
        if trial { url.fragment = "essai-prive" }
        view.loadFileURL(url.url!, allowingReadAccessTo: resource)
        if !smoke { window.makeKeyAndOrderFront(nil) }
    }

    func windowWillClose(_ notification: Notification) {
        completePrint()
        closeSession?()
    }

    private func local(_ url: URL?) -> Bool {
        guard let url = url, url.isFileURL, url.query == nil else { return false }
        return url.host == resource.host && url.standardizedFileURL.path == resource.standardizedFileURL.path
    }

    private func authorized(_ sender: WKWebView, _ frame: WKFrameInfo) -> Bool {
        sender === view && frame.isMainFrame && local(sender.url) && !smoke
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping @MainActor @Sendable (WKNavigationActionPolicy) -> Void) {
        guard let url = action.request.url else { decisionHandler(.cancel); return }
        if webView === printView {
            decisionHandler(url.absoluteString == "about:blank" ? .allow : .cancel)
            return
        }
        if webView === view && action.targetFrame?.isMainFrame == true && local(url) {
            decisionHandler(.allow)
            return
        }
        guard authorized(webView, action.sourceFrame) else { decisionHandler(.cancel); return }
        if url.scheme == "blob" && action.shouldPerformDownload {
            decisionHandler(.download)
            return
        }
        decisionHandler(.cancel)
        if local(url) && url.fragment == "essai-prive" && action.targetFrame == nil {
            openTrial?()
        } else if url.scheme == "https", action.navigationType == .linkActivated,
                  url.host != nil, url.user == nil, url.password == nil {
            NSWorkspace.shared.open(url)
        }
    }

    func webView(_ webView: WKWebView, runOpenPanelWith parameters: WKOpenPanelParameters,
                 initiatedByFrame frame: WKFrameInfo,
                 completionHandler: @escaping @MainActor @Sendable ([URL]?) -> Void) {
        guard authorized(webView, frame) else { completionHandler(nil); return }
        let panel = NSOpenPanel()
        panel.title = "Importer dans BatiCraft"
        panel.prompt = "Importer"
        panel.allowedContentTypes = [.json, .jpeg, .png, .commaSeparatedText, .plainText]
        panel.canChooseDirectories = false
        panel.allowsMultipleSelection = parameters.allowsMultipleSelection
        completionHandler(panel.runModal() == .OK ? panel.urls : nil)
    }

    func webView(_ webView: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) {
        download.delegate = self
    }

    func download(_ download: WKDownload, decideDestinationUsing response: URLResponse,
                  suggestedFilename: String,
                  completionHandler: @escaping @MainActor @Sendable (URL?) -> Void) {
        guard !smoke, local(view.url) else { completionHandler(nil); return }
        do {
            // WKDownload exige une destination qui n'existe pas encore.
            let folder = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
            try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: false,
                                                    attributes: [.posixPermissions: 0o700])
            let file = folder.appendingPathComponent("export")
            let name = (suggestedFilename as NSString).lastPathComponent
            transfers[ObjectIdentifier(download)] = (file, name.isEmpty ? "BatiCraft.json" : name)
            completionHandler(file)
        } catch {
            completionHandler(nil)
            report(error.localizedDescription)
        }
    }

    func downloadDidFinish(_ download: WKDownload) {
        guard let transfer = transfers.removeValue(forKey: ObjectIdentifier(download)) else { return }
        defer { try? FileManager.default.removeItem(at: transfer.file.deletingLastPathComponent()) }
        let panel = NSSavePanel()
        panel.title = "Exporter depuis BatiCraft"
        panel.canCreateDirectories = true
        panel.nameFieldStringValue = transfer.name
        guard panel.runModal() == .OK, let url = panel.url else { return }
        do {
            let bytes = try Data(contentsOf: transfer.file, options: .mappedIfSafe)
            try bytes.write(to: url, options: .atomic)
        } catch { report("Export impossible. " + error.localizedDescription) }
    }

    func download(_ download: WKDownload, didFailWithError error: Error, resumeData: Data?) {
        guard let transfer = transfers.removeValue(forKey: ObjectIdentifier(download)) else { return }
        try? FileManager.default.removeItem(at: transfer.file.deletingLastPathComponent())
        report("Téléchargement interrompu. " + error.localizedDescription)
    }

    func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo,
                 completionHandler: @escaping @MainActor @Sendable () -> Void) {
        if authorized(webView, frame) { report(message) }
        completionHandler()
    }

    private func question(_ message: String) -> NSAlert {
        let dialog = NSAlert()
        dialog.messageText = "BatiCraft"
        dialog.informativeText = message
        dialog.addButton(withTitle: "Valider")
        dialog.addButton(withTitle: "Annuler")
        return dialog
    }

    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo,
                 completionHandler: @escaping @MainActor @Sendable (Bool) -> Void) {
        completionHandler(authorized(webView, frame) && question(message).runModal() == .alertFirstButtonReturn)
    }

    func webView(_ webView: WKWebView, runJavaScriptTextInputPanelWithPrompt prompt: String,
                 defaultText: String?, initiatedByFrame frame: WKFrameInfo,
                 completionHandler: @escaping @MainActor @Sendable (String?) -> Void) {
        guard authorized(webView, frame) else { completionHandler(nil); return }
        if prompt == printKey, let paper = defaultText {
            guard printView == nil else { completionHandler(nil); return }
            // Autre stockage et autre vue. Le processus qui attend la fin
            // du dialogue ne sert jamais de support au rendu d'impression.
            let config = WKWebViewConfiguration()
            config.websiteDataStore = .nonPersistent()
            config.defaultWebpagePreferences.allowsContentJavaScript = false
            let sheet = WKWebView(frame: NSRect(x: 0, y: 0, width: 794, height: 1123), configuration: config)
            printView = sheet
            printReply = completionHandler
            sheet.navigationDelegate = self
            let head = """
            <!doctype html><html lang="fr"><head><meta charset="utf-8">
            <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'">
            <title>BatiCraft</title></head><body>
            """
            sheet.loadHTMLString(head + paper + "</body></html>", baseURL: nil)
            DispatchQueue.main.asyncAfter(deadline: .now() + 30) { [weak self, weak sheet] in
                guard let self = self, let sheet = sheet, self.printView === sheet else { return }
                self.completePrint()
                report("Le document n’a pas pu être préparé pour l’impression.")
            }
            return
        }
        let dialog = question(prompt)
        let field = NSTextField(frame: NSRect(x: 0, y: 0, width: 330, height: 25))
        field.stringValue = defaultText ?? ""
        dialog.accessoryView = field
        dialog.window.initialFirstResponder = field
        completionHandler(dialog.runModal() == .alertFirstButtonReturn ? field.stringValue : nil)
    }

    private func completePrint() {
        let done = printReply
        printReply = nil
        printView?.navigationDelegate = nil
        printView = nil
        done?(nil)
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        if webView === printView {
            // Le délai de chargement ne s'applique pas au dialogue d'impression.
            webView.navigationDelegate = nil
            printView = nil
            let operation = webView.printOperation(with: NSPrintInfo.shared)
            operation.showsPrintPanel = true
            operation.showsProgressPanel = true
            _ = operation.run()
            completePrint()
        } else if smoke { checkEngine() }
    }

    private func checkEngine() {
        let probe = """
        Boolean(document.getElementById('hubChart') && typeof wasm !== 'undefined' && wasm &&
                typeof wasm.progress_at === 'function' && wasm.progress_at(3n, 5000) === 2n)
        """
        view.evaluateJavaScript(probe) { [weak self] value, error in
            if let error = error { finish(1, error.localizedDescription) }
            if value as? Bool == true { finish(0, "BatiCraft OK · hubChart + wasm.progress_at") }
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.2) { self?.checkEngine() }
        }
    }

    private func failed(_ sender: WKWebView, _ error: Error) {
        if sender === printView { completePrint() }
        let problem = error as NSError
        if problem.domain != NSURLErrorDomain || problem.code != NSURLErrorCancelled {
            report(error.localizedDescription)
        }
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        failed(webView, error)
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        failed(webView, error)
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        if webView === printView { completePrint() }
        report("Le moteur d’affichage s’est arrêté. Rouvrez l’application pour retrouver le dernier dossier enregistré.")
    }
}

@MainActor
private final class Application: NSObject, NSApplicationDelegate {
    private var sessions: [UUID: Workshop] = [:]

    func applicationDidFinishLaunching(_ notification: Notification) {
        if smoke {
            DispatchQueue.main.asyncAfter(deadline: .now() + 30) {
                finish(1, "BatiCraft · démarrage incomplet après 30 secondes")
            }
        } else {
            setupMenus()
            NSApp.activate(ignoringOtherApps: true)
        }
        open(trial: false)
    }

    private func open(trial: Bool) {
        guard let html = Bundle.main.url(forResource: "BatiCraft", withExtension: "html") else {
            report("BatiCraft.html manque dans l’application.")
            NSApp.terminate(nil)
            return
        }
        let id = UUID()
        let session = Workshop(resource: html, trial: trial)
        sessions[id] = session
        session.closeSession = { [weak self] in self?.sessions[id] = nil }
        session.openTrial = { [weak self] in self?.open(trial: true) }
        session.start(trial: trial)
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { true }

    @objc private func printPage(_ sender: Any?) {
        guard let current = sessions.values.first(where: { $0.window === NSApp.keyWindow }) else { return }
        current.view.evaluateJavaScript("window.print()") { _, error in
            if let error = error { report(error.localizedDescription) }
        }
    }

    private func setupMenus() {
        let bar = NSMenu()
        func menu(_ title: String) -> NSMenu {
            let item = NSMenuItem(title: title, action: nil, keyEquivalent: "")
            bar.addItem(item)
            let result = NSMenu(title: title)
            item.submenu = result
            return result
        }
        let app = menu("BatiCraft")
        app.addItem(withTitle: "À propos de BatiCraft", action: #selector(NSApplication.orderFrontStandardAboutPanel(_:)), keyEquivalent: "")
        app.addItem(.separator())
        app.addItem(withTitle: "Masquer BatiCraft", action: #selector(NSApplication.hide(_:)), keyEquivalent: "h")
        app.addItem(withTitle: "Quitter BatiCraft", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        let file = menu("Fichier")
        file.addItem(withTitle: "Imprimer…", action: #selector(printPage(_:)), keyEquivalent: "p").target = self
        file.addItem(withTitle: "Fermer", action: #selector(NSWindow.performClose(_:)), keyEquivalent: "w")
        let edit = menu("Édition")
        edit.addItem(withTitle: "Annuler", action: Selector(("undo:")), keyEquivalent: "z")
        edit.addItem(withTitle: "Rétablir", action: Selector(("redo:")), keyEquivalent: "Z")
        edit.addItem(.separator())
        edit.addItem(withTitle: "Couper", action: #selector(NSText.cut(_:)), keyEquivalent: "x")
        edit.addItem(withTitle: "Copier", action: #selector(NSText.copy(_:)), keyEquivalent: "c")
        edit.addItem(withTitle: "Coller", action: #selector(NSText.paste(_:)), keyEquivalent: "v")
        edit.addItem(withTitle: "Tout sélectionner", action: #selector(NSText.selectAll(_:)), keyEquivalent: "a")
        let windows = menu("Fenêtre")
        windows.addItem(withTitle: "Réduire", action: #selector(NSWindow.performMiniaturize(_:)), keyEquivalent: "m")
        windows.addItem(withTitle: "Agrandir", action: #selector(NSWindow.performZoom(_:)), keyEquivalent: "")
        NSApp.windowsMenu = windows
        NSApp.mainMenu = bar
    }
}

@main
private struct BatiCraftMain {
    @MainActor
    static func main() {
        let app = NSApplication.shared
        let delegate = Application()
        app.delegate = delegate
        app.setActivationPolicy(smoke ? .accessory : .regular)
        withExtendedLifetime(delegate) { app.run() }
    }
}
