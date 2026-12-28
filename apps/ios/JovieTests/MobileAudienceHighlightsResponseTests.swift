import Foundation
import Testing
@testable import Jovie

struct MobileAudienceHighlightsResponseTests {
  @Test func decodesMobileAudienceHighlightsPayload() throws {
    let json = """
    {
      "rangeLabel": "Last 7 days",
      "heroLabel": "Profile views",
      "heroValue": 1284,
      "heroDeltaLabel": "+18% vs last week",
      "statTiles": [
        { "label": "Unique fans", "value": 963 },
        { "label": "Subscribed fans", "value": 531, "hint": "55% of fans" },
        { "label": "Link clicks", "value": 893 },
        { "label": "Listen clicks", "value": 342 }
      ],
      "chatPrompt": "Ask Jovie about my audience trends and who is engaging most."
    }
    """

    let response = try JSONDecoder().decode(
      MobileAudienceHighlightsResponse.self,
      from: Data(json.utf8)
    )

    #expect(response.chartValues == nil)
    #expect(response.signedChange == nil)
    #expect(response.heroValue == 1284)
    #expect(response.statTiles.count == 4)
    #expect(response.chatPrompt.contains("audience"))
  }

  @Test func onlySevenMeasuredDaysThatSumToTheHeroCanDraw() {
    var response = MobileAudienceHighlightsResponse.preview
    #expect(response.chartValues?.count == 7)
    #expect(response.signedChange == "+18%")
    #expect(response.displayTiles.map(\.label) == ["Unique fans", "Link clicks", "Subscribed fans", "Listen clicks"])
    response.profileViewsByDay = [response.heroValue]
    #expect(response.chartValues == nil)
    response.profileViewsByDay = Array(repeating: 1, count: 7)
    #expect(response.chartValues == nil)
    response.profileViewsByDay = [-1, 1, 0, 0, 0, 0, response.heroValue]
    #expect(response.chartValues == nil)
  }
}
