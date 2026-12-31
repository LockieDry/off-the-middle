import AVFoundation
import SafariServices
import UIKit
import WebKit

/// Shows the game, which is stored inside the app, and does the few things only a real app
/// can: taps in the hand, the share sheet, and keeping the edges of the screen for batting.
/// The game's side of the conversation is js/app.js.
final class GameController: UIViewController {
    private let site = "https://lockiedry.github.io/off-the-middle/"
    private var web: WKWebView!
    private(set) var ready = false // the game has loaded
    private var league: String? // an invitation to show when it does
    private var invited = false // a link to a league has been followed
    private let tap = UIImpactFeedbackGenerator(style: .medium)

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = UIColor(named: "Board")
        // Mixes with your music, and stays quiet when the phone is on silent.
        try? AVAudioSession.sharedInstance().setCategory(.ambient)

        let config = WKWebViewConfiguration()
        config.setURLSchemeHandler(GameFiles(), forURLScheme: GameFiles.scheme)
        config.userContentController.add(Ear(self), name: "app")
        config.allowsInlineMediaPlayback = true
        web = WKWebView(frame: view.bounds, configuration: config)
        web.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        web.navigationDelegate = self
        web.uiDelegate = self
        web.isOpaque = false
        web.backgroundColor = .clear
        web.scrollView.isScrollEnabled = false // the game scrolls its own pages
        web.scrollView.bounces = false
        web.scrollView.contentInsetAdjustmentBehavior = .never
        web.allowsLinkPreview = false
        #if DEBUG
        if #available(iOS 16.4, *) { web.isInspectable = true }
        #endif
        view.addSubview(web)
        Alerts.shared.game = self
        start()
        tap.prepare()
    }

    private func start() {
        ready = false
        var home = URLComponents(url: GameFiles.home, resolvingAgainstBaseURL: false)!
        if let league { home.queryItems = [URLQueryItem(name: "league", value: league)] }
        league = nil
        web.load(URLRequest(url: home.url!))
    }

    /// A link to a league: the website's, or stickywicket://join?league=CODE.
    func follow(_ link: URL) {
        guard let code = URLComponents(url: link, resolvingAgainstBaseURL: false)?.queryItems?.first(where: { $0.name == "league" })?.value,
              code.range(of: "^[A-Za-z0-9]{1,12}$", options: .regularExpression) != nil else { return }
        invited = true
        uninvite()
        guard ready else {
            league = code
            if web != nil { start() }
            return
        }
        web.evaluateJavaScript("void CK.game.players.follow('\(code)')")
    }

    /// The first time the app is opened, by somebody with no player yet: were they invited?
    private func welcome() {
        let defaults = UserDefaults.standard
        guard !defaults.bool(forKey: "opened") else { return }
        defaults.set(true, forKey: "opened")
        guard !invited, #available(iOS 16.0, *) else { return }
        web.evaluateJavaScript("!CK.game.players.me") { [weak self] new, _ in
            guard let self, new as? Bool == true, !self.invited else { return }
            Invite.offer(in: self.view) { [weak self] code in
                guard let self, let link = URL(string: "\(self.site)?league=\(code)") else { return }
                self.follow(link)
            }
        }
    }

    private func uninvite() {
        if #available(iOS 16.0, *) { view.subviews.compactMap { $0 as? Invite }.forEach { $0.leave() } }
    }

    /// Calls one of the methods of js/players.js.
    func tell(_ method: String, _ said: Any) {
        guard let data = try? JSONSerialization.data(withJSONObject: said, options: .fragmentsAllowed), let json = String(data: data, encoding: .utf8) else { return }
        web.evaluateJavaScript("void CK.game.players.\(method)(\(json))")
    }

    // Batting happens near the bottom edge, where a swipe would otherwise leave the app.
    override var preferredScreenEdgesDeferringSystemGestures: UIRectEdge { .all }
    override var prefersStatusBarHidden: Bool { true }

    fileprivate func hear(_ said: [String: Any]) {
        if let force = said["buzz"] as? Double {
            tap.impactOccurred(intensity: 0.35 + 0.65 * min(1, max(0, force)))
            tap.prepare()
        }
        if said["moved"] != nil { uninvite() }
        if let what = said["alerts"] as? String { Alerts.shared.hear(what) }
        if let text = said["share"] as? String {
            var things: [Any] = [text]
            if let link = (said["url"] as? String).flatMap(URL.init(string:)) { things.append(link) }
            let sheet = UIActivityViewController(activityItems: things, applicationActivities: nil)
            sheet.popoverPresentationController?.sourceView = view // needed on an iPad
            sheet.popoverPresentationController?.sourceRect = CGRect(x: view.bounds.midX, y: view.bounds.midY, width: 0, height: 0)
            present(sheet, animated: true)
        }
    }

    // Privacy and help are pages on the website; so is anything else that isn't the game.
    private func open(_ url: URL) {
        if url.scheme == "mailto" { return UIApplication.shared.open(url) }
        let page = url.scheme == GameFiles.scheme ? URL(string: site + url.lastPathComponent) : url
        guard let page, page.scheme == "https" else { return }
        present(SFSafariViewController(url: page), animated: true)
    }
}

extension GameController: WKNavigationDelegate, WKUIDelegate {
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let url = action.request.url, action.targetFrame != nil else { return decisionHandler(.allow) } // a new window: see below
        if url.scheme == GameFiles.scheme && url.path == GameFiles.home.path { return decisionHandler(.allow) }
        decisionHandler(.cancel)
        open(url)
    }

    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if let url = action.request.url { open(url) }
        return nil
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        ready = true
        Alerts.shared.ready()
        welcome()
        #if DEBUG
        // For trying things by hand:  SIMCTL_CHILD_TRY='CK.App.buzz(1)' xcrun simctl launch …
        if let js = ProcessInfo.processInfo.environment["TRY"] { webView.evaluateJavaScript(js) }
        #endif
    }

    // iOS can throw the page away while the app is in the background. The match is saved.
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        start()
    }
}

/// Passes on what the game says, without keeping the controller alive.
private final class Ear: NSObject, WKScriptMessageHandler {
    weak var game: GameController?
    init(_ game: GameController) { self.game = game }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.frameInfo.isMainFrame, let said = message.body as? [String: Any] else { return }
        game?.hear(said)
    }
}
