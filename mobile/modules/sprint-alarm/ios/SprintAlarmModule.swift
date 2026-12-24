import AlarmKit
import ExpoModulesCore

/// Bridges to AlarmKit. Before iOS 26 apps can't ring like the Clock app, so
/// `access` reports the `notifications` engine and JavaScript schedules those.
public class SprintAlarmModule: Module {
  public func definition() -> ModuleDefinition {
    Name("SprintAlarm")
    Events("onChange")

    Function("access") { () -> [String: Any] in
      guard #available(iOS 26.0, *) else {
        return ["engine": "notifications", "authorized": false]
      }
      let state = AlarmManager.shared.authorizationState
      return ["engine": "clock", "authorized": state == .authorized, "canAsk": state == .notDetermined]
    }

    AsyncFunction("requestAccess") { () async -> Bool in
      guard #available(iOS 26.0, *) else { return false }
      return (try? await AlarmManager.shared.requestAuthorization()) == .authorized
    }

    AsyncFunction("sync") { (group: String, items: String) async throws in
      guard #available(iOS 26.0, *) else { return }
      try await AlarmBook.shared.sync(group: group, itemsJson: items)
    }

    AsyncFunction("dismiss") { (id: String) async in
      guard #available(iOS 26.0, *) else { return }
      await AlarmBook.shared.dismiss(id)
      self.sendEvent("onChange")
    }

    // iOS draws the ringing alarm itself, over everything, so there is none to report.
    Function("ringing") { () -> [String: Any]? in nil }

    AsyncFunction("snoozed") { () async -> [[String: Any]] in
      guard #available(iOS 26.0, *) else { return [] }
      return await AlarmBook.shared.snoozed()
    }
  }
}
