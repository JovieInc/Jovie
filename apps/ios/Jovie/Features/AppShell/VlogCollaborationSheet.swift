@preconcurrency import MultipeerConnectivity
import Observation
import SwiftUI

struct VlogCollaborationSheet: View {
  @Environment(\.dismiss) private var dismiss
  @Environment(\.scenePhase) private var scenePhase
  @State private var nearby = NearbyVlogInvitation()

  var body: some View {
    NavigationStack {
      Group {
        if nearby.phase == .hosting && nearby.guestCode == nil {
          invitation
        } else if nearby.phase == .failed {
          failure
        } else {
          sessionList
        }
      }
      .navigationTitle("Vlog Collaboration")
      .toolbar {
        ToolbarItem(placement: .confirmationAction) {
          Button("Done") { dismiss() }
        }
      }
    }
    .onAppear {
      if let fixture = LaunchFixtures.overlay { nearby.showFixture(fixture) }
    }
    .onDisappear { nearby.stop() }
    .onChange(of: scenePhase) { _, phase in
      if phase == .background { nearby.stop() }
    }
  }

  private var invitation: some View {
    ScrollView {
      JovieEmptyState(
        artwork: .code(nearby.code), title: "Film together",
        detail: "They open this too, then tap your code.",
        action: .init(label: "Join theirs instead", id: "film-join") {
          nearby.stop()
          nearby.browse()
        },
        filled: false
      )
    }
    .background(JovieColor.backgroundBase)
    .toolbar {
      ToolbarItem(placement: .cancellationAction) {
        Button("End Nearby Session", action: nearby.stop)
      }
    }
  }

  private var failure: some View {
    GeometryReader { proxy in
      ScrollView {
        JovieEmptyState(
          artwork: .phones, title: "Couldn’t find them",
          detail: "Open this on both phones, then tap the code.",
          action: .init(label: "Try again", id: "film-retry", perform: nearby.retry),
          footer: .init(
            label: "Still nothing? **Open Settings**", id: "film-settings",
            perform: JovieEmptyState.Action.settings.perform
          )
        )
        .frame(minHeight: proxy.size.height)
      }
    }
    .background(JovieColor.backgroundBase)
  }

  private var sessionList: some View {
    List {
      switch nearby.phase {
      case .idle:
        Button("Invite Nearby Collaborator", action: nearby.host)
        Button("Join Nearby Vlog", action: nearby.browse)
      case .hosting:
        Text("Invite code: \(nearby.code)")
        Text("Ask your collaborator to open Join Nearby Vlog and tap this code.")
        if let guestCode = nearby.guestCode {
          Text("Join request from \(guestCode)")
          Button("Accept Join Request", action: nearby.accept)
          Button("Decline", action: nearby.decline)
        }
      case .browsing:
        if nearby.hosts.isEmpty {
          Text("Looking for nearby vlog invites…")
        }
        ForEach(nearby.hosts, id: \.self) { peer in
          Button("Join \(peer.displayName)") { nearby.join(peer) }
        }
      case .connecting:
        if let guestCode = nearby.guestCode {
          Text("Ask the host to accept code \(guestCode).")
        } else {
          Text("Waiting for the connection…")
        }
      case .connected:
        Text("Collaborator connected")
        Text("Vlog recordings stay on the device that records them.")
      case .failed:
        EmptyView()
      }
      if nearby.phase != .idle {
        Button("End Nearby Session", action: nearby.stop)
      }
    }
  }
}

@MainActor
@Observable
private final class NearbyVlogInvitation: NSObject {
  enum Phase {
    case idle, hosting, browsing, connecting, connected, failed
  }

  private(set) var phase: Phase = .idle
  private(set) var hosts: [MCPeerID] = []
  private(set) var guestCode: String?
  private(set) var code = ""

  private static let service = "jovie-vlog"
  @ObservationIgnored private var advertiser: MCNearbyServiceAdvertiser?
  @ObservationIgnored private var browser: MCNearbyServiceBrowser?
  @ObservationIgnored private var session: MCSession?
  @ObservationIgnored private var invitationReply: ((Bool, MCSession?) -> Void)?
  @ObservationIgnored private var invitationTimeout: Task<Void, Never>?

  func showFixture(_ fixture: LaunchFixtures.Overlay) {
    guard phase == .idle else { return }
    switch fixture {
    case .hosting:
      code = makePeer().displayName
      phase = .hosting
    case .failed:
      phase = .failed
    default:
      break
    }
  }

  func host() {
    guard phase == .idle else { return }
    let peer = makePeer()
    code = peer.displayName
    configureSession(peer)
    let advertiser = MCNearbyServiceAdvertiser(
      peer: peer, discoveryInfo: nil, serviceType: Self.service
    )
    self.advertiser = advertiser
    advertiser.delegate = self
    phase = .hosting
    advertiser.startAdvertisingPeer()
  }

  func retry() {
    guard phase == .failed else { return }
    stop()
    if code.isEmpty { browse() } else { host() }
  }

  func browse() {
    guard phase == .idle else { return }
    code = ""
    let peer = makePeer()
    configureSession(peer)
    let browser = MCNearbyServiceBrowser(peer: peer, serviceType: Self.service)
    self.browser = browser
    browser.delegate = self
    phase = .browsing
    browser.startBrowsingForPeers()
  }

  func join(_ peer: MCPeerID) {
    guard phase == .browsing, hosts.contains(peer), let session else { return }
    phase = .connecting
    guestCode = session.myPeerID.displayName
    browser?.invitePeer(peer, to: session, withContext: nil, timeout: 30)
    startTimeout()
  }

  func accept() {
    guard phase == .hosting, let reply = invitationReply, let session else { return }
    clearInvitation()
    advertiser?.stopAdvertisingPeer()
    phase = .connecting
    reply(true, session)
    startTimeout()
  }

  func decline() {
    let reply = invitationReply
    clearInvitation()
    reply?(false, nil)
  }

  func stop() {
    decline()
    advertiser?.stopAdvertisingPeer()
    advertiser = nil
    browser?.stopBrowsingForPeers()
    browser = nil
    session?.disconnect()
    session = nil
    hosts = []
    phase = .idle
  }

  private func clearInvitation() {
    invitationTimeout?.cancel()
    invitationTimeout = nil
    invitationReply = nil
    guestCode = nil
  }

  private func startTimeout() {
    invitationTimeout = Task { [weak self] in
      do {
        try await Task.sleep(for: .seconds(25))
      } catch {
        return
      }
      guard let self else { return }
      if self.phase == .hosting {
        self.decline()
      } else if self.phase == .connecting {
        self.fail()
      }
    }
  }

  private func fail() {
    stop()
    phase = .failed
  }

  private func makePeer() -> MCPeerID {
    MCPeerID(displayName: String(Int.random(in: 100_000...999_999)))
  }

  private nonisolated static func isInviteCode(_ value: String) -> Bool {
    value.utf8.count == 6 && value.utf8.allSatisfy { (48...57).contains($0) }
  }

  private func configureSession(_ peer: MCPeerID) {
    let session = MCSession(peer: peer, securityIdentity: nil, encryptionPreference: .required)
    session.delegate = self
    self.session = session
  }
}

extension NearbyVlogInvitation: MCNearbyServiceAdvertiserDelegate {
  nonisolated func advertiser(
    _ advertiser: MCNearbyServiceAdvertiser,
    didReceiveInvitationFromPeer peerID: MCPeerID,
    withContext context: Data?,
    invitationHandler: @escaping (Bool, MCSession?) -> Void
  ) {
    Task { @MainActor in
      guard self.advertiser === advertiser, phase == .hosting,
            invitationReply == nil, Self.isInviteCode(peerID.displayName) else {
        invitationHandler(false, nil)
        return
      }
      invitationReply = invitationHandler
      guestCode = peerID.displayName
      startTimeout()
    }
  }

  nonisolated func advertiser(
    _ advertiser: MCNearbyServiceAdvertiser, didNotStartAdvertisingPeer error: Error
  ) {
    Task { @MainActor in
      if self.advertiser === advertiser { fail() }
    }
  }
}

extension NearbyVlogInvitation: MCNearbyServiceBrowserDelegate {
  nonisolated func browser(
    _ browser: MCNearbyServiceBrowser, foundPeer peerID: MCPeerID,
    withDiscoveryInfo info: [String: String]?
  ) {
    Task { @MainActor in
      guard self.browser === browser, phase == .browsing, !hosts.contains(peerID) else { return }
      guard Self.isInviteCode(peerID.displayName) else { return }
      hosts.append(peerID)
    }
  }

  nonisolated func browser(_ browser: MCNearbyServiceBrowser, lostPeer peerID: MCPeerID) {
    Task { @MainActor in
      guard self.browser === browser else { return }
      hosts.removeAll { $0 == peerID }
    }
  }

  nonisolated func browser(
    _ browser: MCNearbyServiceBrowser, didNotStartBrowsingForPeers error: Error
  ) {
    Task { @MainActor in
      if self.browser === browser { fail() }
    }
  }
}

extension NearbyVlogInvitation: MCSessionDelegate {
  nonisolated func session(_ session: MCSession, peer peerID: MCPeerID, didChange state: MCSessionState) {
    Task { @MainActor in
      guard self.session === session else { return }
      switch state {
      case .connected:
        clearInvitation()
        browser?.stopBrowsingForPeers()
        phase = .connected
      case .notConnected:
        if phase == .connecting || phase == .connected { fail() }
      case .connecting:
        break
      @unknown default:
        fail()
      }
    }
  }

  // This invitation carries no recordings or other content.
  nonisolated func session(_ session: MCSession, didReceive data: Data, fromPeer peerID: MCPeerID) {}
  nonisolated func session(
    _ session: MCSession, didReceive stream: InputStream, withName streamName: String,
    fromPeer peerID: MCPeerID
  ) {}
  nonisolated func session(
    _ session: MCSession, didStartReceivingResourceWithName resourceName: String,
    fromPeer peerID: MCPeerID, with progress: Progress
  ) {
    progress.cancel()
  }
  nonisolated func session(
    _ session: MCSession, didFinishReceivingResourceWithName resourceName: String,
    fromPeer peerID: MCPeerID, at localURL: URL?, withError error: Error?
  ) {}
}

struct VlogShellActions: View {
  let record: () -> Void
  let collaborate: () -> Void

  var body: some View {
    Button(action: record) {
      Label("Vlog Mode", systemImage: "video")
    }
    .accessibilityLabel("Open Vlog Mode")
    .accessibilityHint("Start a private on-device vlog in Prompt Mode")
    .accessibilityIdentifier("shell-vlog-open")

    Button(action: collaborate) {
      Label("Vlog Collaboration", systemImage: "person.2")
    }
    .accessibilityIdentifier("shell-vlog-collaboration")
  }
}

extension AppRouteManifest {
  static let vlogCaptureRoute = AppRouteEntry(
    id: "overlay.teleprompter",
    title: "Vlog Mode",
    classification: .gated,
    presentation: .overlay,
    source: "Jovie/Features/Teleprompter/TeleprompterOverlayView.swift",
    userTask: "Record a scripted vlog take",
    stateOwner: "AppShellView.teleprompterProposal",
    entry: "Actions ▸ Vlog Mode or a chat video proposal",
    exit: "Close → shell; Save → surface.library",
    gate: "chatEnabled",
    issue: "JOV-5075",
    test: "-ui-testing-teleprompter fixture"
  )

  static let vlogCollaborationRoute = AppRouteEntry(
    id: "sheet.vlogCollaboration",
    title: "Vlog Collaboration",
    classification: .gated,
    presentation: .sheet,
    source: "Jovie/Features/AppShell/VlogCollaborationSheet.swift",
    userTask: "Invite or join a nearby vlog collaborator",
    stateOwner: "AppShellView.isShowingVlogCollaboration",
    entry: "Actions ▸ Vlog Collaboration",
    exit: "Done or swipe down",
    gate: "chatEnabled",
    issue: "JOV-16826",
    test: "VlogCollaborationUITests.testVlogCollaborationOpensWithInviteAndJoinActions"
  )
}
