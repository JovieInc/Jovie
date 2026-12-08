import Foundation
import Security

enum NativeSessionKeychainBackend: String {
  case dataProtection = "data_protection"
#if os(macOS)
  case legacy
#endif
}

/// Only raw Security calls are replaceable. The store holds its lock across
/// backend selection and all operations that combine Keychain and metadata.
struct NativeSessionSecurityOperations: Sendable {
  var delete: @Sendable (CFDictionary) -> OSStatus
  var add: @Sendable (CFDictionary) -> OSStatus
  var copy: @Sendable (CFDictionary) -> (OSStatus, Data?)
  static let live = Self(
    delete: { SecItemDelete($0) }, add: { SecItemAdd($0, nil) },
    copy: { query in
      var item: CFTypeRef?
      let status = SecItemCopyMatching(query, &item)
      return (status, item as? Data)
    }
  )

  private static let account = "nativeSessionToken"

#if os(macOS)
  func probeSessionKeychainBackend() -> NativeSessionKeychainBackend {
    // A copy can return item-not-found even when adding requires a missing
    // entitlement. Probe write access before any session query or mutation.
    let probeAccount = Self.account + ".probe." + UUID().uuidString
    let status = addItem(Data([0]), using: .dataProtection, account: probeAccount)
    if status == errSecSuccess {
      _ = delete(baseQuery(using: .dataProtection, account: probeAccount) as CFDictionary)
    }
    return status == errSecMissingEntitlement ? .legacy : .dataProtection
  }
#endif

  func addSessionToken(_ data: Data, using backend: NativeSessionKeychainBackend) -> OSStatus {
    addItem(data, using: backend, account: Self.account)
  }

  func copySessionToken(using backend: NativeSessionKeychainBackend) -> (OSStatus, Data?) {
    var query = baseQuery(using: backend, account: Self.account)
    query[kSecReturnData as String] = true
    query[kSecMatchLimit as String] = kSecMatchLimitOne
    return copy(query as CFDictionary)
  }

  @discardableResult
  func deleteSessionToken(using backend: NativeSessionKeychainBackend) -> OSStatus {
    delete(baseQuery(using: backend, account: Self.account) as CFDictionary)
  }

  private func addItem(_ data: Data, using backend: NativeSessionKeychainBackend, account: String) -> OSStatus {
    var query = baseQuery(using: backend, account: account)
    if backend == .dataProtection {
      query[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
    }
    query[kSecValueData as String] = data
    return add(query as CFDictionary)
  }

  private func baseQuery(using backend: NativeSessionKeychainBackend, account: String) -> [String: Any] {
    var query: [String: Any] = [
      kSecClass as String: kSecClassGenericPassword,
      kSecAttrService as String: NativeAuthPlatform.service,
      kSecAttrAccount as String: account,
    ]
#if os(macOS)
    if backend == .dataProtection { query[kSecUseDataProtectionKeychain as String] = true }
#endif
    return query
  }
}
