import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif
import JovieKit

typealias PhoneEnvelope = ApprovalEnvelope<String, String>

extension ApprovalEnvelope.Item where Workspace == String, Decision == String {
  var needsConfirmation: Bool { requestedSchema != nil }
  var canSwipe: Bool { risk == "low" && source != "release-draft" && !needsConfirmation }
  var fact: String { facts?.first ?? recommendation }
  func offers(_ yes: Bool) -> Bool {
    availableDecisions?.contains(yes ? "approve" : "reject") == true
  }
}

enum PhoneAnswer {
  case accepted([PhoneEnvelope.Item])
  case changed
  case held(String)
}

struct PhoneApprovalClient: Sendable {
  private struct Observation: Decodable {
    let decision: String
    let observation: PhoneEnvelope
  }

  private struct Failure: Decodable {
    let error: String
    let reason: String?
  }

  private struct Body: Encodable {
    let decision: String
    let revision: String
    let via = "app"
    let content: [String: String]?
  }

  let base: URL
  let send: @Sendable (URLRequest) async throws -> (Data, Int)

  private func request(for id: String? = nil) -> URLRequest {
    var url = base.appending(path: "/api/mobile/v1/approvals")
    if let id { url = url.appending(path: id).appending(path: "decision") }
    var request = URLRequest(url: url.appending(queryItems: [.init(name: "workspace", value: "customer")]))
    request.cachePolicy = .reloadIgnoringLocalCacheData
    request.setValue("application/json", forHTTPHeaderField: "Accept")
    return request
  }

  private func checked(_ envelope: PhoneEnvelope) throws -> [PhoneEnvelope.Item] {
    guard envelope.contract == "jovie.approval/v1", envelope.workspace == "customer",
          envelope.pendingCount == envelope.items.count,
          Set(envelope.items.map(\.id)).count == envelope.pendingCount,
          envelope.items.allSatisfy({
            $0.contract == envelope.contract && $0.workspace == envelope.workspace &&
            $0.state == "open" && UUID(uuidString: $0.id) != nil &&
            $0.revision.wholeMatch(of: #/[a-f0-9]{32}/#) != nil
          }) else { throw URLError(.cannotParseResponse) }
    return envelope.items
  }

  func load() async throws -> [PhoneEnvelope.Item] {
    let (data, status) = try await send(request())
    guard status == 200 else { throw URLError(.badServerResponse) }
    return try checked(JSONDecoder().decode(PhoneEnvelope.self, from: data))
  }

  func answer(_ item: PhoneEnvelope.Item, yes: Bool, confirmed: Bool) async throws -> PhoneAnswer {
    guard item.offers(yes), confirmed == (yes && item.needsConfirmation) else {
      throw URLError(.badURL)
    }
    var post = request(for: item.id)
    post.httpMethod = "POST"
    post.setValue("application/json", forHTTPHeaderField: "Content-Type")
    let verb = yes ? "approve" : "reject"
    post.httpBody = try JSONEncoder().encode(Body(
      decision: verb, revision: item.revision, content: confirmed ? ["confirm":"send"] : nil
    ))
    let (data, status) = try await send(post)
    let decoder = JSONDecoder()
    if status == 409 || status == 410 {
      if let failure = try? decoder.decode(Failure.self, from: data),
         failure.error == "approval_held", let reason = failure.reason { return .held(reason) }
      return .changed
    }
    guard status == 200 else { throw URLError(.badServerResponse) }
    let response = try decoder.decode(Observation.self, from: data)
    guard response.decision == verb else { throw URLError(.cannotParseResponse) }
    return .accepted(try checked(response.observation))
  }
}
