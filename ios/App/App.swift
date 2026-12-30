import UIKit
import UserNotifications

@main
class AppDelegate: UIResponder, UIApplicationDelegate {
    func application(_ application: UIApplication, configurationForConnecting session: UISceneSession, options: UIScene.ConnectionOptions) -> UISceneConfiguration {
        let scene = UISceneConfiguration(name: nil, sessionRole: session.role)
        scene.delegateClass = SceneDelegate.self
        return scene
    }

    // Alerts when someone in your league makes a hundred: see Alerts.swift.
    func application(_ application: UIApplication, didFinishLaunchingWithOptions options: [UIApplication.LaunchOptionsKey: Any]? = nil) -> Bool {
        UNUserNotificationCenter.current().delegate = Alerts.shared
        return true
    }

    func application(_ application: UIApplication, didRegisterForRemoteNotificationsWithDeviceToken token: Data) {
        Alerts.shared.registered(token)
    }

    func application(_ application: UIApplication, didFailToRegisterForRemoteNotificationsWithError error: Error) {
        Alerts.shared.answer(["no": "failed"])
    }
}

class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options: UIScene.ConnectionOptions) {
        guard let scene = scene as? UIWindowScene else { return }
        let window = UIWindow(windowScene: scene)
        let game = GameController()
        // A link to a league can be what opened the app.
        if let link = options.urlContexts.first?.url ?? options.userActivities.compactMap(\.webpageURL).first { game.follow(link) }
        window.rootViewController = game
        window.makeKeyAndVisible()
        self.window = window
    }

    func scene(_ scene: UIScene, openURLContexts contexts: Set<UIOpenURLContext>) {
        if let link = contexts.first?.url { follow(link) }
    }

    func scene(_ scene: UIScene, continue activity: NSUserActivity) {
        if let link = activity.webpageURL { follow(link) }
    }

    private func follow(_ link: URL) {
        (window?.rootViewController as? GameController)?.follow(link)
    }
}
