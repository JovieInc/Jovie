import Foundation
import Security
import XCTest
@testable import JovieMac

#if DEBUG
@MainActor
final class MacSessionKeychainBackendTests: XCTestCase {
  func testMacMissingDataProtectionEntitlementPersistsRotatesAndClearsLegacySession() throws {
    let fixture = MacStorageFixture()
    defer { fixture.finish() }

    let session = NativeStoredSession(userID: "customer", token: "original", expiresAt: .distantFuture)
    let attempt = NativeSessionTokenStore.beginAuthAttempt()
    XCTAssertEqual(NativeSessionTokenStore.commit(attempt, session: session)?.outcome, .persisted)
    XCTAssertEqual(NativeSessionTokenStore.load(), session)
    XCTAssertEqual(UserDefaults.standard.string(forKey: MobileAuthDiagnostics.sessionKeychainBackendKey), "legacy")

    let authorization = try XCTUnwrap(NativeSessionTokenStore.requestAuthorization())
    let response = try XCTUnwrap(HTTPURLResponse(url: URL(string: "https://jov.ie")!, statusCode: 200,
      httpVersion: nil, headerFields: ["set-auth-token": "rotated"]))
    NativeSessionTokenStore.refresh(from: response, authorizedBy: authorization)
    XCTAssertEqual(NativeSessionTokenStore.load()?.token, "rotated")
    XCTAssertNil(fixture.defaults.object(forKey: NativeAuthPlatform.storagePrefix + ".nativeSession.token"))

    let initialQueries = fixture.security.queries
    XCTAssertEqual(initialQueries.filter { $0.dataProtection == true }.count, 1)
    XCTAssertTrue(initialQueries.filter { $0.account == "nativeSessionToken" }.allSatisfy {
      $0.service == NativeAuthPlatform.service && $0.dataProtection == nil
    })

    // Re-select with the same keychain bytes, as a fresh process would.
    _ = NativeSessionTokenStore.replaceSecurityOperationsForTesting(fixture.security.operations)
    XCTAssertEqual(NativeSessionTokenStore.load()?.token, "rotated")
    NativeSessionTokenStore.clear()
    XCTAssertNil(fixture.security.sessionData)
    XCTAssertNil(NativeSessionTokenStore.load())
    XCTAssertEqual(fixture.security.queries.filter { $0.dataProtection == true }.count, 2)
  }
}

private final class MacSecurityScript: @unchecked Sendable {
  private enum Operation { case add, copy, delete }
  private typealias Query = (service: String?, account: String?, dataProtection: Bool?)
  private let lock = NSLock()
  private var items: [String: Data] = [:]
  private var scopes: [Query] = []

  var queries: [(service: String?, account: String?, dataProtection: Bool?)] {
    lock.withLock { scopes }
  }

  var sessionData: Data? { lock.withLock { items["nativeSessionToken"] } }

  var operations: NativeSessionSecurityOperations {
    NativeSessionSecurityOperations(
      delete: { self.run(.delete, $0).0 },
      add: { self.run(.add, $0).0 },
      copy: { self.run(.copy, $0) }
    )
  }

  private func run(_ operation: Operation, _ query: CFDictionary) -> (OSStatus, Data?) {
    lock.withLock {
      let query = query as NSDictionary
      let account = query[kSecAttrAccount] as? String
      let dataProtection = query[kSecUseDataProtectionKeychain] as? Bool
      scopes.append((query[kSecAttrService] as? String, account, dataProtection))
      guard let account else { return (errSecParam, nil) }
      if dataProtection == true {
        return (operation == .copy ? errSecItemNotFound : errSecMissingEntitlement, nil)
      }
      switch operation {
      case .add:
        items[account] = query[kSecValueData] as? Data
        return (errSecSuccess, nil)
      case .copy:
        let bytes = items[account]
        return (bytes == nil ? errSecItemNotFound : errSecSuccess, bytes)
      case .delete:
        items.removeValue(forKey: account)
        return (errSecSuccess, nil)
      }
    }
  }
}

@MainActor
private final class MacStorageFixture {
  let domain = "JovieMacStorageTests.\(UUID().uuidString)"
  let defaults: UserDefaults
  let security = MacSecurityScript()
  private let priorDefaults: UserDefaults?
  private let priorSecurity: NativeSessionSecurityOperations
  private let priorBackend: Any?

  init() {
    defaults = UserDefaults(suiteName: domain)!
    priorDefaults = NativeSessionTokenStore.replaceDefaultsForTesting(defaults)
    priorSecurity = NativeSessionTokenStore.replaceSecurityOperationsForTesting(security.operations)
    priorBackend = UserDefaults.standard.object(forKey: MobileAuthDiagnostics.sessionKeychainBackendKey)
    NativeSessionTokenStore.clear()
  }

  func finish() {
    NativeSessionTokenStore.clear()
    _ = NativeSessionTokenStore.replaceSecurityOperationsForTesting(priorSecurity)
    _ = NativeSessionTokenStore.replaceDefaultsForTesting(priorDefaults)
    UserDefaults.standard.set(priorBackend, forKey: MobileAuthDiagnostics.sessionKeychainBackendKey)
    defaults.removePersistentDomain(forName: domain)
  }
}
#endif
