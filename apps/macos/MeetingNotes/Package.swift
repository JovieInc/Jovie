// swift-tools-version: 5.10
import PackageDescription

let package = Package(
  name: "MeetingNotes",
  platforms: [
    .macOS(.v14),
  ],
  products: [
    .library(name: "MeetingNotesCore", targets: ["MeetingNotesCore"]),
  ],
  targets: [
    .target(
      name: "MeetingNotesCore",
      dependencies: [],
      path: "Sources/MeetingNotesCore",
      linkerSettings: [
        .linkedLibrary("sqlite3"),
      ]
    ),
    .testTarget(
      name: "MeetingNotesCoreTests",
      dependencies: ["MeetingNotesCore"],
      path: "Tests/MeetingNotesCoreTests"
    ),
  ]
)