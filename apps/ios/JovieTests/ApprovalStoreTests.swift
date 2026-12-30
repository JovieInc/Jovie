import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif
import Testing
@testable import Jovie

@MainActor
private final class BarHarness {
  var time = 0.0
  var requests: [URLRequest] = []
  var status = 200
  var held = false
  var refused = false
  var expire: (() -> Void)?
  var decisions = ["approve","reject"]
  var risk = "low"
  var source = "profile-approval"
  var schema = false
  var next = true
  var stillOpen = false
  var offlineRefresh = false
  var getCount = 0
  let id = "00000000-0000-4000-8000-000000000001"
  let revision = String(repeating: "a", count: 32)

  func envelope(nextOnly: Bool) -> [String: Any] {
    var item: [String: Any] = [
      "contract": "jovie.approval/v1", "workspace": "customer", "id": id,
      "revision": revision, "title": "Review artwork", "recommendation": "New crop",
      "state": "open", "risk": risk, "source": source, "availableDecisions": decisions,
      "facts": ["Goes to about 42 fans who agreed to get texts."]
    ]
    if schema { item["requestedSchema"] = ["required": ["confirm"]] }
    var items = nextOnly ? [] : [item]
    if next {
      item["id"] = "00000000-0000-4000-8000-000000000002"
      item["title"] = "Review cover"
      items.append(item)
    }
    return ["contract":"jovie.approval/v1", "workspace":"customer",
            "pendingCount":items.count, "items":items]
  }

  func client() -> PhoneApprovalClient {
    PhoneApprovalClient(base: URL(fileURLWithPath: "/fixture")) { request in
      try await self.reply(request)
    }
  }

  func reply(_ request: URLRequest) throws -> (Data, Int) {
    var response: [String: Any]
    let code: Int
    if request.httpMethod == "POST" {
      self.requests.append(request)
      if self.status == 0 { throw URLError(.notConnectedToInternet) }
      code = self.status
      let body = try JSONSerialization.jsonObject(with: request.httpBody ?? Data()) as? [String: Any]
      response = self.held ? ["error":"approval_held", "reason":"Check the link"] :
        ["decision":body?["decision"] ?? "", "observation":self.envelope(nextOnly: true)]
    } else {
      self.getCount += 1
      if self.offlineRefresh { throw URLError(.notConnectedToInternet) }
      response = self.envelope(nextOnly: self.getCount > 1 && !self.held && !self.stillOpen)
      code = 200
    }
    return (try JSONSerialization.data(withJSONObject: response), code)
  }

  func start() async -> ApprovalStore {
    let store = ApprovalStore(now: { self.time }, automatic: false, background: { expire in
      if self.refused { return nil }
      self.expire = expire
      return { self.expire = nil }
    })
    await store.connect(client())
    time += 0.6
    return store
  }

  func advance(_ seconds: Double, _ store: ApprovalStore) async {
    time += seconds
    await store.flushIfDue()
  }
}

@MainActor
struct ApprovalStoreTests {
  @Test(arguments: [true, false])
  func commitsOnceAtFourSeconds(approve: Bool) async throws {
    let h = BarHarness()
    let store = await h.start()
    store.choose(approve)
    await h.advance(3.9, store)
    #expect(h.requests.isEmpty)
    await h.advance(0.1, store)
    await h.advance(60, store)
    #expect(h.requests.count == 1)
    let request = try #require(h.requests.first)
    #expect(request.url?.path.hasSuffix("/approvals/" + h.id + "/decision") == true)
    #expect(request.url?.query == "workspace=customer")
    let body = try JSONDecoder().decode([String:String].self, from: request.httpBody ?? Data())
    #expect(body == ["via":"app","revision":h.revision,"decision": approve ? "approve" : "reject"])
  }

  @Test func lateUndoNeverDispatches() async {
    let h = BarHarness()
    let store = await h.start()
    store.choose(true)
    await h.advance(3.9, store)
    store.undo()
    await h.advance(60, store)
    #expect(h.requests.isEmpty)
    #expect(store.item?.id == h.id)
  }

  @Test(arguments: ["granted", "refused", "expired"])
  func background(_ kind: String) async {
    let h = BarHarness()
    h.refused = kind == "refused"
    let store = await h.start()
    store.choose(false)
    store.enterBackground()
    #expect(h.requests.isEmpty)
    if kind == "expired" { h.expire?() }
    await h.advance(4, store)
    #expect(h.requests.count == (kind == "granted" ? 1 : 0))
    if kind != "granted" { #expect(store.item?.id == h.id && !store.waiting) }
  }

  @Test(arguments: ["relaunch", "signout", "workspace"])
  func invalidate(_ reason: String) async {
    let h = BarHarness()
    var store = await h.start()
    store.choose(true)
    if reason == "relaunch" {
      store = await h.start()
    } else {
      store.disconnect()
      if reason == "workspace" { await store.connect(h.client()) }
    }
    await h.advance(60, store)
    #expect(h.requests.isEmpty)
  }

  @Test func changingScreensKeepsShellDeadline() async {
    let h = BarHarness()
    let shell = await h.start()
    var screen: ApprovalStore? = shell
    screen?.choose(true)
    screen = nil
    await h.advance(3.99, shell)
    #expect(h.requests.isEmpty)
    await h.advance(0.02, shell)
    #expect(h.requests.count == 1)
  }

  @Test func doubleTapAndNextGuard() async {
    let h = BarHarness()
    let store = await h.start()
    store.choose(true)
    store.choose(false)
    await h.advance(4, store)
    #expect(store.item?.title == "Review cover")
    await h.advance(0.4, store)
    store.choose(false)
    store.swipe(150)
    await h.advance(4, store)
    #expect(h.requests.count == 1)
  }

  @Test(arguments: ["spend","outbound","secrets","prod_data","irreversible","unknown"])
  func onlyLowSwipes(_ risk: String) async {
    let h = BarHarness()
    h.risk = risk
    let store = await h.start()
    store.swipe(180)
    store.swipe(-180)
    await h.advance(5, store)
    #expect(h.requests.isEmpty)
    store.choose(true)
    await h.advance(4, store)
    #expect(h.requests.count == 1)
  }

  @Test(arguments: [true, false])
  func outboundDraft(_ text: Bool) async throws {
    let h = BarHarness()
    h.source = "release-draft"
    h.risk = "outbound"
    h.schema = text
    let store = await h.start()
    store.swipe(190)
    store.swipe(-190)
    await h.advance(5, store)
    #expect(h.requests.isEmpty)
    store.choose(true)
    if text {
      await h.advance(5, store)
      #expect(store.confirming && h.requests.isEmpty)
      store.confirmSend()
    }
    await h.advance(3.9, store)
    #expect(h.requests.isEmpty)
    await h.advance(0.11, store)
    let body = try #require(h.requests.first?.httpBody)
    let json = try JSONSerialization.jsonObject(with: body) as? [String: Any]
    let content = json?["content"] as? [String: String]
    #expect(content == (text ? ["confirm":"send"] : nil))
  }

  @Test(arguments: [1.0,-1.0])
  func threshold(_ sign: Double) async {
    let h = BarHarness()
    let store = await h.start()
    store.swipe(103 * sign)
    await h.advance(5, store)
    #expect(h.requests.isEmpty)
    store.swipe(104 * sign)
    await h.advance(4, store)
    #expect(h.requests.count == 1)
  }

  @Test(arguments: [409,410,0,500,499])
  func outcome(_ code: Int) async {
    let h = BarHarness()
    h.held = code == 499
    h.status = h.held ? 409 : code
    h.stillOpen = code == 0 || code == 500
    let store = await h.start()
    store.choose(true)
    await h.advance(4, store)
    if code == 409 || code == 410 {
      #expect(store.item?.title == "Review cover" && h.getCount == 2)
    } else {
      #expect(store.item?.id == h.id)
      #expect(store.message == (h.held ? "Check the link" : nil))
      #expect(store.failed == (h.held ? nil : true))
    }
  }

  @Test func failedAnswerTriesAgainWithTheSameUndo() async {
    let h = BarHarness()
    h.status = 0
    h.stillOpen = true
    let store = await h.start()
    store.choose(false)
    await h.advance(4, store)
    #expect(store.failed == false && h.requests.count == 1)
    store.choose(true)
    #expect(!store.waiting)
    h.status = 200
    store.retry()
    #expect(store.waiting && store.failed == nil)
    await h.advance(3.9, store)
    #expect(h.requests.count == 1)
    await h.advance(0.1, store)
    #expect(h.requests.count == 2 && store.item?.title == "Review cover")
  }

  @Test func lostReplyNeverClaimsNothingWentOut() async {
    let h = BarHarness()
    h.status = 0
    let store = await h.start()
    store.choose(true)
    await h.advance(4, store)
    #expect(store.failed == nil && store.item?.title == "Review cover")
    let offline = BarHarness()
    offline.status = 0
    let second = await offline.start()
    offline.offlineRefresh = true
    second.choose(true)
    await offline.advance(4, second)
    #expect(second.failed == nil && second.needsRefresh)
  }

  @Test(arguments: [0, 500])
  func ambiguousSendRequiresFreshState(_ code: Int) async {
    let h = BarHarness()
    h.source = "release-draft"
    h.schema = true
    h.risk = "outbound"
    h.status = code
    let store = await h.start()
    h.offlineRefresh = true
    store.choose(true)
    store.confirmSend()
    await h.advance(4, store)
    #expect(h.getCount == 2 && store.needsRefresh)
    store.choose(true)
    store.confirmSend()
    await h.advance(5, store)
    #expect(h.requests.count == 1)
    h.offlineRefresh = false
    await store.refresh()
    #expect(store.item?.title == "Review cover")
  }
}

extension ApprovalStoreTests {
  @Test func sidebarAndVerticalDragsDoNotDecide() async {
    let h = BarHarness()
    let store = await h.start()
    store.swipe(170, y: 200, start: 200)
    store.swipe(170, y: 4, start: 19)
    await h.advance(4, store)
    #expect(h.requests.isEmpty)
    store.swipe(104, y: 1, start: 20)
    await h.advance(4, store)
    #expect(h.requests.count == 1)
  }

  @Test func confirmationCanBeCancelledAndIsNotReused() async throws {
    let h = BarHarness()
    h.risk = "outbound"
    h.source = "release-draft"
    h.schema = true
    let store = await h.start()
    store.choose(true)
    store.cancelConfirmation()
    await h.advance(5, store)
    #expect(h.requests.isEmpty)
    store.choose(false)
    await h.advance(4, store)
    let data = try #require(h.requests.first?.httpBody)
    let body = try JSONDecoder().decode([String:String].self, from: data)
    #expect(body["decision"] == "reject" && body["content"] == nil)
  }

  @Test func holdReloadsRevisionBeforeAnotherAnswer() async {
    let h = BarHarness()
    h.held = true
    h.status = 409
    let store = await h.start()
    store.choose(true)
    await h.advance(4, store)
    #expect(h.getCount == 2)
    #expect(store.message == "Check the link")
  }

  @Test func resumeDoesNotReplaceConfirmation() async {
    let h = BarHarness()
    h.schema = true
    let store = await h.start()
    store.choose(true)
    await store.refresh()
    #expect(h.getCount == 1 && store.confirming)
    #expect(h.requests.isEmpty)
  }

  @Test func enforceAdvertisedAnswers() async {
    let h = BarHarness()
    h.decisions = ["reject"]
    let store = await h.start()
    store.choose(true)
    store.swipe(180)
    await h.advance(5, store)
    #expect(h.requests.isEmpty)
    store.choose(false)
    await h.advance(4, store)
    #expect(h.requests.count == 1)
  }
}
