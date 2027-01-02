import SwiftUI
import JovieKit

struct ChatApprovalBar<Composer: View>: View {
  @Environment(ApprovalStore.self) private var store: ApprovalStore?
  @Environment(PlanStore.self) private var plan: PlanStore?
  @Environment(\.accessibilityReduceMotion) private var calm
  @Environment(\.chatSurfaceVisible) private var active
  @Binding var compact: Bool
  let resting: Bool
  let fixture: JovieBarState?
  let billingURL: URL
  @ViewBuilder var composer: () -> Composer
  @Environment(\.openURL) private var openURL
  @State private var enabled = false
  @State private var drag = 0.0
  @State private var beganReady: Bool?

  private var mode: JovieBarState {
    if let fixture { return fixture }
    let waiting = store?.waiting == true
    if Connectivity.shared.isOffline && !waiting { return .offline("You can still read your chats") }
    guard let store else { return rest }
    if store.asking { return rest }
    if store.needsRefresh {
      return .question("arrow.clockwise", "Check approvals", store.message ?? "", "Ask", "Refresh")
    }
    guard let item = store.item else { return rest }
    if store.failed != nil {
      return .notice(.init(title: item.title + " didn’t send", fact: "Nothing went out yet",
                           pill: "Try again", opens: true))
    }
    if let deadline = store.deadline {
      return .undo(item.title + (store.approving ? " approved" : " rejected"), store.approving, deadline)
    }
    return .approval(item.title, store.message ?? item.fact, item.offers(true), item.offers(false))
  }

  /// The bar with nothing to approve: what the plan needs, or the ask box.
  private var rest: JovieBarState {
    if var notice = planNotice {
      // Asking about an approval always leads back to it.
      notice.closes = store?.asking == true
      return .notice(notice)
    }
    return compact && resting ? .small : .ask
  }

  private var planNotice: JovieBarNotice? {
    guard let plan else { return nil }
    return plan.plan?.notice(cardSeen: plan.cardSeen, sellsHere: plan.sellsHere)
  }

  private func answerNotice() {
    if store?.failed != nil, store?.asking != true { store?.retry(); return }
    guard let plan else { return }
    if plan.plan?.block(cardSeen: plan.cardSeen) == .unchecked {
      Task { await plan.refresh() }
    } else {
      openURL(billingURL)
    }
  }

  private func leaveNotice() {
    if store?.asking == true { store?.finishAsking() }
    else if store?.failed != nil { store?.dismissFailure() }
    else { plan?.cardSeen = true }
  }

  var body: some View {
    let displayed = mode
    let canDrag = displayed.name == "approval" && fixture == nil
    JovieBar(state: displayed, primary: {
      if displayed.name == "notice" { answerNotice() }
      else if store?.needsRefresh == true { Task { await store?.refresh() } }
      else if enabled { store?.choose(true) }
    }, secondary: {
      if store?.needsRefresh == true { store?.ask() }
      else if store?.waiting == true { store?.undo() }
      else if enabled { store?.choose(false) }
    }, askAbout: {
      if displayed.name == "notice" { leaveNotice() } else if enabled { store?.ask() }
    }, restore: { compact = false }, ask: composer)
    .accessibilityElement(children: .contain)
    .accessibilityIdentifier("shared-bar-" + displayed.name)
    .accessibilityValue(enabled && canDrag ? "Ready" : "")
    .task(id: displayed.name) {
      enabled = false
      guard canDrag else { return }
      store?.presented()
      do { try await Task.sleep(for: .milliseconds(500)) } catch { return }
      enabled = true
    }
    .offset(x: calm ? 0 : drag)
    .overlay { if drag != 0 && store?.item?.canSwipe == true { cover } }
    .background {
      if canDrag {
        GeometryReader { proxy in
          let frame = proxy.frame(in: .named("app-shell"))
          Color.clear.preference(key: AppShellRailSwipeExclusionFramesKey.self,
            value: [CGRect(x: frame.minX + 20, y: frame.minY, width: max(0, frame.width - 20), height: frame.height)])
        }
      }
    }
    .simultaneousGesture(swipe, isEnabled: canDrag)
    .onChange(of: active) { if active { store?.presented() } }
    .onChange(of: store?.item?.id) { compact = false; drag = 0 }
    .alert("Send this text?", isPresented: Binding(
      get: { store?.confirming == true }, set: { _ in }
    )) {
      Button("Cancel", role: .cancel) { store?.cancelConfirmation() }
      Button("Send text") { store?.confirmSend() }
    } message: {
      Text((store?.item?.fact ?? "") + " This text can't be unsent.")
    }
    .alert("Sending status", isPresented: Binding(
      get: { store?.statusNotice != nil }, set: { if !$0 { store?.dismissNotice() } }
    )) {
      Button("OK") { store?.dismissNotice() }
    } message: {
      Text(store?.statusNotice ?? "")
    }
  }

  private var swipe: some Gesture {
    DragGesture(minimumDistance: 8)
      .onChanged { event in
        if beganReady == nil { beganReady = enabled && store?.canInteract == true }
        let x = event.translation.width
        guard beganReady == true, event.startLocation.x >= 20, event.startLocation.y <= 56,
              abs(x) > 1.35 * abs(event.translation.height),
              let store, store.canInteract else { drag = 0; return }
        if store.item?.canSwipe == true {
          drag = store.item?.offers(x > 0) == true ? x : 0
        } else {
          drag = calm ? 0 : min(18, max(-18, x))
          store.suggestTap()
        }
      }
      .onEnded { event in
        defer { beganReady = nil }
        if beganReady == true, event.startLocation.y <= 56 {
          store?.swipe(event.translation.width, y: event.translation.height, start: event.startLocation.x)
        }
        withAnimation(calm ? .linear(duration: 0.1) : JovieMotion.subtle.speed(0.15 / 0.20)) {
          drag = 0
        }
      }
  }

  private var cover: some View {
    GeometryReader { proxy in
      let yes = drag > 0
      let amount = abs(drag)
      let width = calm ? proxy.size.width : min(amount, proxy.size.width)
      ZStack(alignment: .top) {
        (yes ? JovieColor.imageForeground : JovieColor.dockReject)
          .ignoresSafeArea(.container, edges: .bottom)
        Label(yes ? "Approve" : "Reject", systemImage: yes ? "checkmark" : "xmark")
          .font(JovieFont.body(size: 14, weight: .medium))
          .foregroundStyle(yes ? JovieColor.textInverse : JovieColor.textPrimary)
          .fixedSize().frame(height: 56).opacity(min(1, max(0, (amount - 34) / 40)))
      }
      .frame(width: width)
      .frame(maxWidth: .infinity, alignment: yes ? .leading : .trailing)
    }.allowsHitTesting(false).accessibilityHidden(true)
  }
}
