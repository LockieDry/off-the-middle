import UIKit
import UserNotifications

/// Alerts from Apple when someone in your league makes a hundred. The game asks for them
/// (js/players.js) and keeps the phone's address in the database (supabase/alerts.sql).
final class Alerts: NSObject, UNUserNotificationCenterDelegate {
    static let shared = Alerts()
    weak var game: GameController?
    private var tapped: String? // the league of an alert that opened the app

    func hear(_ what: String) {
        let center = UNUserNotificationCenter.current()
        switch what {
        case "ask":
            center.requestAuthorization(options: [.alert, .sound]) { yes, _ in self.register(yes) }
        case "renew":
            center.getNotificationSettings { self.register($0.authorizationStatus == .authorized) }
        case "settings":
            if let url = URL(string: UIApplication.openSettingsURLString) { UIApplication.shared.open(url) }
        default:
            break
        }
    }

    private func register(_ allowed: Bool) {
        DispatchQueue.main.async {
            if allowed { UIApplication.shared.registerForRemoteNotifications() } else { self.answer(["no": "denied"]) }
        }
    }

    func registered(_ token: Data) {
        #if DEBUG
        let sandbox = true // Apple keeps copies run from Xcode apart
        #else
        let sandbox = false
        #endif
        answer(["token": token.map { String(format: "%02x", $0) }.joined(), "sandbox": sandbox])
    }

    func answer(_ said: [String: Any]) {
        game?.tell("alerts", said)
    }

    /// The game has loaded, so an alert that opened the app can be followed.
    func ready() {
        guard let league = tapped else { return }
        tapped = nil
        game?.tell("fromAlert", league)
    }

    // The app is already open: leave it in the list and don't cover the bowler.
    func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification, withCompletionHandler done: @escaping (UNNotificationPresentationOptions) -> Void) {
        done([.list])
    }

    func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse, withCompletionHandler done: @escaping () -> Void) {
        tapped = response.notification.request.content.userInfo["league"] as? String ?? ""
        if game?.ready == true { ready() }
        done()
    }
}
