import Foundation
import WebKit

/// Hands the game its own files from inside the app, so it starts without a connection.
/// Never change the address: saved careers and logins belong to it.
final class GameFiles: NSObject, WKURLSchemeHandler {
    static let scheme = "game"
    static let home = URL(string: "game://app/index.html")!
    private let root = Bundle.main.resourceURL!.appendingPathComponent("www").standardizedFileURL
    private let kinds = ["html": "text/html", "css": "text/css", "js": "text/javascript", "svg": "image/svg+xml", "png": "image/png"]

    func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
        let url = task.request.url!
        let file = root.appendingPathComponent(url.path).standardizedFileURL
        guard file.path.hasPrefix(root.path + "/"), let kind = kinds[file.pathExtension], let data = try? Data(contentsOf: file) else {
            return task.didFailWithError(URLError(.fileDoesNotExist))
        }
        let headers = ["Content-Type": "\(kind); charset=utf-8", "Content-Length": "\(data.count)", "Cache-Control": "no-store"]
        task.didReceive(HTTPURLResponse(url: url, statusCode: 200, httpVersion: "HTTP/1.1", headerFields: headers)!)
        task.didReceive(data)
        task.didFinish()
    }

    func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {}
}
