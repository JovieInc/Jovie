import SwiftUI

/// The plan someone is on, before anything opens the browser. Paying, changing
/// and receipts all stay on Jovie's own billing page.
struct PlanView: View {
  @Environment(PlanStore.self) private var store: PlanStore?
  @Environment(\.openURL) private var openURL
  @Environment(\.scenePhase) private var phase
  let billingURL: URL

  var body: some View {
    ScrollView {
      if let plan = store?.plan {
        if plan.verified {
          details(plan)
        } else {
          unavailable("Couldn’t check your plan", "Nothing about it has changed.")
        }
      } else if store == nil || store?.didFail == true {
        unavailable("Your plan didn’t load", "Nothing about it has changed.")
      } else {
        ProgressView("Checking your plan").labelsHidden()
          .frame(maxWidth: .infinity).padding(.top, 80)
      }
    }
    .background(JovieColor.backgroundBase.ignoresSafeArea())
    .navigationTitle("Plan")
    .navigationBarTitleDisplayMode(.large)
    .accessibilityIdentifier("plan-view")
    .task { await store?.refresh() }
    // Back from the billing page: show what changed there.
    .onChange(of: phase) {
      if phase == .active { Task { await store?.refresh() } }
    }
  }

  private func details(_ plan: MobilePlan) -> some View {
    VStack(alignment: .leading, spacing: 0) {
      if plan.paid {
        JovieRow(icon: "creditcard", title: plan.name, detail: plan.dateLine(),
                 action: "Manage", id: "plan-manage", perform: openBilling)
        JovieRow(icon: "doc.text", title: "Receipts",
                 action: "Open", id: "plan-receipts", perform: openBilling)
      } else {
        JovieRow(icon: "person", title: plan.name, detail: plan.weekly)
        if plan.cardFailed {
          JovieRow(icon: "creditcard", title: "Your card didn’t go through",
                   detail: "Pro is off until it does",
                   action: "Update", filled: true, id: "plan-update", perform: openBilling)
        } else if store?.sellsHere == true, let offer = plan.offer {
          JovieRow(icon: "creditcard", title: offer.name, detail: offer.price(),
                   action: "Get Pro", filled: true, id: "plan-get-pro", perform: openBilling)
          additions(offer)
        }
      }
    }
    .frame(maxWidth: .infinity, alignment: .leading)
    .padding(.horizontal, 20)
  }

  private func additions(_ offer: MobilePlan.Offer) -> some View {
    VStack(alignment: .leading, spacing: 0) {
      Text("What Pro adds")
        .font(JovieFont.body(size: 13))
        .foregroundStyle(JovieColor.textSecondary)
        .padding(.bottom, 6)
        .accessibilityAddTraits(.isHeader)
      ForEach(offer.adds, id: \.self) { item in
        HStack(spacing: 14) {
          Text(item.label).foregroundStyle(JovieColor.textPrimary)
          Spacer(minLength: 0)
          Text(item.value).font(JovieFont.body(size: 14))
            .foregroundStyle(JovieColor.textSecondary)
            .multilineTextAlignment(.trailing)
        }
        .font(JovieFont.body(size: 15))
        .frame(minHeight: 48)
        .accessibilityElement(children: .combine)
      }
    }
    .padding(.top, 28)
  }

  private func unavailable(_ title: String, _ detail: String) -> some View {
    JovieEmptyState(
      artwork: .bare, title: title, detail: detail,
      action: .init(label: "Try again", id: "plan-retry") { Task { await store?.refresh() } }
    )
    .padding(.horizontal, JovieSpacing.large)
  }

  private func openBilling() { openURL(billingURL) }
}

/// An icon, one or two lines and at most one answer.
struct JovieRow: View {
  let icon: String
  let title: String
  var detail: String? = nil
  var action: String? = nil
  var filled = false
  var id = ""
  var perform: () -> Void = {}
  @Environment(\.dynamicTypeSize) private var size

  var body: some View {
    let layout = size.isAccessibilitySize
      ? AnyLayout(VStackLayout(alignment: .leading, spacing: 4))
      : AnyLayout(HStackLayout(spacing: 16))
    layout {
      HStack(spacing: 16) {
        Image(systemName: icon)
          .font(.system(size: 18))
          .frame(width: 22)
          .foregroundStyle(JovieColor.textSecondary)
          .accessibilityHidden(true)
        VStack(alignment: .leading, spacing: 1) {
          Text(title).font(JovieFont.body(size: 16))
            .foregroundStyle(JovieColor.textPrimary)
          if let detail {
            Text(detail).font(JovieFont.body(size: 14))
              .foregroundStyle(JovieColor.textSecondary)
          }
        }
        .accessibilityElement(children: .combine)
        Spacer(minLength: 0)
      }
      if let action {
        Button(action: perform) {
          Text(action)
            .font(JovieFont.body(size: 14, weight: .semibold))
            .foregroundStyle(filled ? JovieColor.textInverse : JovieColor.textPrimary)
            .fixedSize()
            .padding(.horizontal, filled ? 16 : 0)
            .frame(minHeight: 34)
            .background { if filled { Capsule().fill(JovieColor.imageForeground) } }
            .frame(minWidth: 44, minHeight: 44)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel("\(action), \(title)")
        .accessibilityIdentifier(id)
      }
    }
    .frame(minHeight: 64)
  }
}
