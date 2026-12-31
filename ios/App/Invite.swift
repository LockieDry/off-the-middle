import UIKit

/// The App Store doesn't pass on the link somebody followed to get here. So the website
/// copies the invitation when they tap to get the app, and the first time the app opens it
/// offers to paste it. Only the system's own Paste button can read what was copied: until
/// it is tapped the app knows there is a link there, but not what it says.
@available(iOS 16.0, *)
final class Invite: UIView {
    private let words = UILabel()
    private let found: (String) -> Void
    private var upright: [NSLayoutConstraint] = []
    private var sideways: [NSLayoutConstraint] = [] // on the left, clear of the menu

    /// Asks once ever, and only if there is a link to paste.
    static func offer(in view: UIView, found: @escaping (String) -> Void) {
        UIPasteboard.general.detectPatterns(for: [.probableWebURL]) { result in
            guard case .success(let kinds) = result, kinds.contains(.probableWebURL) else { return }
            DispatchQueue.main.async { Invite(found).show(in: view) }
        }
    }

    /// The league's code, from a link to it or a message with one in.
    static func code(in text: String) -> String? {
        guard let at = text.range(of: "[?&]league=[A-Za-z0-9]{1,12}(?![A-Za-z0-9])", options: .regularExpression) else { return nil }
        return text[at].split(separator: "=").last.map(String.init)
    }

    private init(_ found: @escaping (String) -> Void) {
        self.found = found
        super.init(frame: .zero)
        pasteConfiguration = UIPasteConfiguration(acceptableTypeIdentifiers: ["public.text", "public.url"])
        let cream = UIColor(red: 0.94, green: 0.91, blue: 0.82, alpha: 1)
        let dark = UIColor(red: 0.08, green: 0.16, blue: 0.12, alpha: 1)
        backgroundColor = cream
        layer.cornerRadius = 12
        layer.shadowOpacity = 0.35
        layer.shadowRadius = 14
        layer.shadowOffset = CGSize(width: 0, height: 4)

        words.text = "Invited to a league?"
        words.textColor = dark
        words.numberOfLines = 0
        words.font = UIFontMetrics(forTextStyle: .body).scaledFont(for: UIFont(name: "GillSans", size: 19) ?? .systemFont(ofSize: 18), maximumPointSize: 26)
        words.adjustsFontForContentSizeCategory = true

        let look = UIPasteControl.Configuration()
        look.baseBackgroundColor = UIColor(red: 0.95, green: 0.69, blue: 0.33, alpha: 1)
        look.baseForegroundColor = dark
        look.cornerStyle = .medium
        look.displayMode = .iconAndLabel
        let paste = UIPasteControl(configuration: look)
        paste.target = self

        let close = UIButton(type: .system, primaryAction: UIAction(image: UIImage(systemName: "xmark")) { [weak self] _ in self?.leave() })
        close.tintColor = dark
        close.accessibilityLabel = "Close"

        let row = UIStackView(arrangedSubviews: [words, paste, close])
        row.alignment = .center
        row.spacing = 10
        row.translatesAutoresizingMaskIntoConstraints = false
        addSubview(row)
        words.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
        for part in [paste, close] { part.setContentHuggingPriority(.required, for: .horizontal) }
        NSLayoutConstraint.activate([
            row.leadingAnchor.constraint(equalTo: leadingAnchor, constant: 16),
            row.trailingAnchor.constraint(equalTo: trailingAnchor, constant: -6),
            row.topAnchor.constraint(equalTo: topAnchor, constant: 10),
            row.bottomAnchor.constraint(equalTo: bottomAnchor, constant: -10),
            close.widthAnchor.constraint(equalToConstant: 44),
            close.heightAnchor.constraint(equalToConstant: 44),
        ])
    }

    required init?(coder: NSCoder) { nil }

    private func show(in view: UIView) {
        translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(self)
        let safe = view.safeAreaLayoutGuide
        let wide = widthAnchor.constraint(equalTo: safe.widthAnchor, constant: -28)
        wide.priority = .defaultHigh
        upright = [centerXAnchor.constraint(equalTo: safe.centerXAnchor), wide, widthAnchor.constraint(lessThanOrEqualToConstant: 440)]
        sideways = [
            leadingAnchor.constraint(equalTo: safe.leadingAnchor, constant: 8),
            NSLayoutConstraint(item: self, attribute: .trailing, relatedBy: .equal, toItem: view, attribute: .trailing, multiplier: 0.43, constant: 0),
        ]
        topAnchor.constraint(equalTo: safe.topAnchor, constant: 84).isActive = true // under the logo
        turn()
        alpha = 0
        UIView.animate(withDuration: 0.25) { self.alpha = 1 }
        UIAccessibility.post(notification: .layoutChanged, argument: words)
    }

    override func traitCollectionDidChange(_ was: UITraitCollection?) {
        super.traitCollectionDidChange(was)
        turn()
    }

    private func turn() {
        let flat = traitCollection.verticalSizeClass == .compact
        NSLayoutConstraint.deactivate(flat ? upright : sideways)
        NSLayoutConstraint.activate(flat ? sideways : upright)
    }

    func leave() {
        UIView.animate(withDuration: 0.2, animations: { self.alpha = 0 }) { _ in self.removeFromSuperview() }
    }

    override func paste(itemProviders: [NSItemProvider]) {
        guard let item = itemProviders.first(where: { $0.canLoadObject(ofClass: NSString.self) || $0.canLoadObject(ofClass: NSURL.self) }) else { return wrong() }
        let kind: NSItemProviderReading.Type = item.canLoadObject(ofClass: NSString.self) ? NSString.self : NSURL.self
        item.loadObject(ofClass: kind) { [weak self] got, _ in
            let text = (got as? String) ?? (got as? URL)?.absoluteString ?? ""
            DispatchQueue.main.async {
                guard let self else { return }
                guard let code = Invite.code(in: text) else { return self.wrong() }
                self.leave()
                self.found(code)
            }
        }
    }

    private func wrong() {
        words.text = "That isn't a league link. Tap the one you were sent."
        UIAccessibility.post(notification: .announcement, argument: words.text)
    }
}
