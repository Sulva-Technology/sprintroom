import ActivityKit
import AlarmKit
import AppIntents
import Foundation
import SwiftUI

@available(iOS 26.0, *)
struct SprintAlarmMetadata: AlarmMetadata {}

/// One alarm as JavaScript described it: `at` (epoch ms), `local` ("2026-12-25T07:00") or `weekly`.
struct AlarmItem: Codable, Equatable {
  struct Weekly: Codable, Equatable {
    var hour: Int
    var minute: Int
    /// Sunday = 0.
    var days: [Int]
  }

  var id: String
  var title: String
  var snoozeMinutes: Int?
  /// One of the app's own sounds, without `.wav`. Nil: the phone's alarm sound.
  var sound: String?
  var at: Double?
  var local: String?
  var weekly: Weekly?

  /// When a one-time alarm is due. Nil for repeating ones.
  var due: Date? {
    if let at { return Date(timeIntervalSince1970: at / 1000) }
    guard let local else { return nil }
    let parts = local.split(whereSeparator: { "-T:".contains($0) }).compactMap { Int($0) }
    guard parts.count == 5 else { return nil }
    return Calendar(identifier: .gregorian).date(
      from: DateComponents(year: parts[0], month: parts[1], day: parts[2], hour: parts[3], minute: parts[4])
    )
  }
}

/// Remembers which AlarmKit alarm belongs to which SprintRoom one, and keeps the two in step.
@available(iOS 26.0, *)
actor AlarmBook {
  static let shared = AlarmBook()

  private struct Entry: Codable {
    var group: String
    var item: AlarmItem
    var uuid: UUID
  }

  private static let key = "SprintAlarm.entries"
  private static let snoozeGroup = "snooze"
  private var entries: [Entry]

  private init() {
    let data = UserDefaults.standard.data(forKey: Self.key) ?? Data()
    entries = (try? JSONDecoder().decode([Entry].self, from: data)) ?? []
  }

  private func save() {
    UserDefaults.standard.set(try? JSONEncoder().encode(entries), forKey: Self.key)
  }

  /// Make `group` exactly these items. Unchanged alarms are left alone, so one that is ringing keeps ringing.
  func sync(group: String, itemsJson: String) async throws {
    let wanted = try JSONDecoder().decode([AlarmItem].self, from: Data(itemsJson.utf8))
    let live = Set(((try? AlarmManager.shared.alarms) ?? []).map(\.id))

    for entry in entries where entry.group == group {
      if live.contains(entry.uuid), wanted.contains(entry.item) { continue }
      // Already due: it is ringing or about to. Only an explicit dismiss silences it.
      if let due = entry.item.due, due <= .now, !wanted.contains(where: { $0.id == entry.item.id }) { continue }
      try? AlarmManager.shared.cancel(id: entry.uuid)
      entries.removeAll { $0.uuid == entry.uuid }
    }
    entries.removeAll { !live.contains($0.uuid) }
    save()

    for item in wanted where !entries.contains(where: { $0.group == group && $0.item == item }) {
      try await add(item, group: group)
    }
  }

  func snooze(_ item: AlarmItem, ringing: UUID) async throws {
    // The alert stays up for a custom button until it is stopped.
    try? AlarmManager.shared.stop(id: ringing)
    removeSnooze(of: item.id)
    var again = item
    again.weekly = nil
    again.local = nil
    again.at = Date.now.addingTimeInterval(Double(item.snoozeMinutes ?? 9) * 60).timeIntervalSince1970 * 1000
    try await add(again, group: Self.snoozeGroup)
  }

  /// Silence `id` if it is ringing, and forget its snooze.
  func dismiss(_ id: String) {
    for entry in entries where entry.item.id == id {
      let ringing = (try? AlarmManager.shared.alarms)?.first { $0.id == entry.uuid }?.state == .alerting
      if ringing { try? AlarmManager.shared.stop(id: entry.uuid) }
    }
    removeSnooze(of: id)
  }

  func snoozed() -> [[String: Any]] {
    entries.compactMap { entry in
      guard entry.group == Self.snoozeGroup, let at = entry.item.at, at > Date.now.timeIntervalSince1970 * 1000 else { return nil }
      return ["id": entry.item.id, "title": entry.item.title, "at": at]
    }
  }

  private func removeSnooze(of id: String) {
    for entry in entries where entry.group == Self.snoozeGroup && entry.item.id == id {
      try? AlarmManager.shared.cancel(id: entry.uuid)
      entries.removeAll { $0.uuid == entry.uuid }
    }
    save()
  }

  private func add(_ item: AlarmItem, group: String) async throws {
    guard let schedule = schedule(for: item) else { return }
    let uuid = UUID()
    let snoozes = (item.snoozeMinutes ?? 0) > 0
    let alert = AlarmPresentation.Alert(
      title: LocalizedStringResource(stringLiteral: item.title),
      stopButton: AlarmButton(text: "Stop", textColor: .white, systemImageName: "stop.fill"),
      secondaryButton: snoozes ? AlarmButton(text: "Snooze", textColor: .white, systemImageName: "zzz") : nil,
      secondaryButtonBehavior: snoozes ? .custom : nil
    )
    let configuration = AlarmManager.AlarmConfiguration<SprintAlarmMetadata>.alarm(
      schedule: schedule,
      attributes: AlarmAttributes(
        presentation: AlarmPresentation(alert: alert),
        metadata: SprintAlarmMetadata(),
        tintColor: Color(red: 0.039, green: 0.373, blue: 0.329)
      ),
      secondaryIntent: snoozes ? SnoozeAlarmIntent(item: item, ringing: uuid) : nil,
      sound: item.sound.map { .named("\($0).wav") } ?? .default
    )
    _ = try await AlarmManager.shared.schedule(id: uuid, configuration: configuration)
    entries.append(Entry(group: group, item: item, uuid: uuid))
    save()
  }

  private func schedule(for item: AlarmItem) -> Alarm.Schedule? {
    if let weekly = item.weekly {
      let names: [Locale.Weekday] = [.sunday, .monday, .tuesday, .wednesday, .thursday, .friday, .saturday]
      return .relative(.init(
        time: .init(hour: weekly.hour, minute: weekly.minute),
        repeats: .weekly(weekly.days.map { names[$0] })
      ))
    }
    guard let due = item.due, due > .now else { return nil }
    if item.local != nil, due.timeIntervalSinceNow < 24 * 60 * 60 {
      // Tied to the wall clock, so it follows the phone across time zones.
      let time = Calendar.current.dateComponents([.hour, .minute], from: due)
      return .relative(.init(time: .init(hour: time.hour ?? 0, minute: time.minute ?? 0), repeats: .never))
    }
    return .fixed(due)
  }
}

/// The Snooze button. AlarmKit's own countdown needs a widget extension; ringing again later doesn't.
@available(iOS 26.0, *)
struct SnoozeAlarmIntent: LiveActivityIntent {
  static var title: LocalizedStringResource = "Snooze alarm"
  static var isDiscoverable: Bool = false

  @Parameter(title: "Alarm")
  var itemJson: String

  @Parameter(title: "Ringing")
  var ringing: String

  init() {}

  init(item: AlarmItem, ringing: UUID) {
    self.itemJson = (try? JSONEncoder().encode(item)).map { String(decoding: $0, as: UTF8.self) } ?? ""
    self.ringing = ringing.uuidString
  }

  func perform() async throws -> some IntentResult {
    let item = try JSONDecoder().decode(AlarmItem.self, from: Data(itemJson.utf8))
    if let uuid = UUID(uuidString: ringing) {
      try await AlarmBook.shared.snooze(item, ringing: uuid)
    }
    return .result()
  }
}
