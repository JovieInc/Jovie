import SwiftUI

@MainActor @Observable
final class ProfileDraft {
  var displayName: String { didSet { errorMessage = nil } }
  var username: String { didSet { errorMessage = nil } }
  var isSubmitting = false
  var errorMessage: String?

  init(displayName: String, username: String) {
    self.displayName = displayName
    self.username = username
  }
}

struct OnboardingSession<Content: View>: View {
  @State private var draft: ProfileDraft
  private let content: (ProfileDraft) -> Content

  init(displayName: String, username: String, @ViewBuilder content: @escaping (ProfileDraft) -> Content) {
    _draft = State(initialValue: ProfileDraft(displayName: displayName, username: username))
    self.content = content
  }

  var body: some View { content(draft) }
}

struct NeedsOnboardingView: View {
  @Bindable var draft: ProfileDraft
  let onComplete: @MainActor (String, String) async -> String?
  @FocusState private var focusedField: Field?

  private enum Field {
    case displayName
    case username
  }

  private var canSubmit: Bool {
    !draft.displayName.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty &&
      !draft.username.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty &&
      !draft.isSubmitting
  }

  var body: some View {
    ZStack {
      JovieColor.backgroundBase.ignoresSafeArea()

      ScrollView {
        VStack(alignment: .leading, spacing: JovieSpacing.large) {
          VStack(alignment: .leading, spacing: JovieSpacing.small) {
            Text("Finish Your Profile")
              .font(JovieFont.display(size: 28))
              .foregroundStyle(JovieColor.textPrimary)

            Text("Choose how fans will see you on Jovie.")
              .font(JovieFont.body(size: 16))
              .foregroundStyle(JovieColor.textSecondary)
          }

          VStack(alignment: .leading, spacing: JovieSpacing.medium) {
            profileField(
              title: "Display name",
              text: $draft.displayName,
              field: .displayName,
              contentType: .name
            )
            profileField(
              title: "Public handle",
              text: $draft.username,
              field: .username,
              contentType: .username
            )
            .textInputAutocapitalization(.never)
            .autocorrectionDisabled()
          }

          errorSlot

          Button {
            submit()
          } label: {
            HStack(spacing: JovieSpacing.small) {
              if draft.isSubmitting {
                ProgressView()
                  .tint(JovieColor.backgroundBase)
              }
              Text(draft.isSubmitting ? "Saving…" : "Finish Profile")
            }
            .frame(maxWidth: .infinity)
          }
          .buttonStyle(JoviePillButtonStyle(filled: true))
          .disabled(!canSubmit)
          .accessibilityIdentifier("profile-completion-submit")
        }
        .padding(JovieSpacing.xLarge)
      }
      .scrollDismissesKeyboard(.interactively)
    }
  }

  private var errorSlot: some View {
    Text(draft.errorMessage ?? " ")
      .font(JovieFont.body(size: 14))
      .foregroundStyle(JovieColor.errorText)
      .lineLimit(nil)
      .fixedSize(horizontal: false, vertical: true)
      .multilineTextAlignment(.leading)
      .frame(maxWidth: .infinity, alignment: .topLeading)
      .frame(minHeight: Self.errorSlotHeight)
      .opacity(draft.errorMessage == nil ? 0 : 1)
      .accessibilityHidden(draft.errorMessage == nil)
      .accessibilityIdentifier(draft.errorMessage == nil ? "" : "profile-completion-error")
  }

  private static let errorSlotHeight: CGFloat = 40

  private func profileField(
    title: String,
    text: Binding<String>,
    field: Field,
    contentType: UITextContentType
  ) -> some View {
    VStack(alignment: .leading, spacing: JovieSpacing.small) {
      Text(title)
        .font(JovieFont.body(size: 13))
        .foregroundStyle(JovieColor.textSecondary)
      TextField(title, text: text)
        .textContentType(contentType)
        .focused($focusedField, equals: field)
        .submitLabel(field == .displayName ? .next : .done)
        .onSubmit {
          if field == .displayName {
            focusedField = .username
          } else if canSubmit {
            submit()
          }
        }
        .padding(.horizontal, JovieSpacing.medium)
        .frame(minHeight: 52)
        .background(JovieColor.surface1)
        .clipShape(RoundedRectangle(cornerRadius: JovieRadius.medium))
        .overlay {
          RoundedRectangle(cornerRadius: JovieRadius.medium)
            .stroke(JovieColor.borderSubtle, lineWidth: 1)
        }
        .foregroundStyle(JovieColor.textPrimary)
        .accessibilityIdentifier(
          field == .displayName
            ? "profile-completion-display-name"
            : "profile-completion-handle"
        )
    }
  }

  private func submit() {
    guard canSubmit else { return }
    focusedField = nil
    draft.errorMessage = nil
    draft.isSubmitting = true

    let name = draft.displayName
    let handle = draft.username
    Task { @MainActor in
      let error = await onComplete(name, handle)
      if draft.displayName == name, draft.username == handle {
        draft.errorMessage = error
      }
      draft.isSubmitting = false
    }
  }
}
