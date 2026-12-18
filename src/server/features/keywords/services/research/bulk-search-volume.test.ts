import { expect, it, vi } from "vitest";
import { getBulkSearchVolume } from "./bulk-search-volume";

const mocks = vi.hoisted(() => ({ adsSearchVolume: vi.fn() }));
vi.mock("@/server/features/seo-intelligence/repository", () => ({
  SeoIntelligenceRepository: {
    createApiJob: async () => {},
    markJobRunning: async () => true,
    updateJob: async () => {},
  },
}));
vi.mock("@/server/lib/dataforseo", () => ({
  createDataforseoClient: () => ({
    keywords: { adsSearchVolume: mocks.adsSearchVolume },
  }),
}));

it("retains bid, competition and monthly metrics from the existing response", async () => {
  mocks.adsSearchVolume.mockResolvedValue([
    {
      keyword: "blender",
      competition: "HIGH",
      competition_index: 80,
      low_top_of_page_bid: 0.5,
      high_top_of_page_bid: 2,
      monthly_searches: [{ year: 2026, month: 1, search_volume: 120 }],
    },
  ]);
  const rows = await getBulkSearchVolume(
    {
      projectId: "project",
      keywords: ["blender"],
      locationCode: 2826,
      languageCode: "en",
    },
    { organizationId: "org", userId: "user", userEmail: "user@example.com" },
  );
  expect(rows[0]).toMatchObject({
    competitionCategory: "HIGH",
    competitionIndex: 80,
    competition: 0.8,
    lowTopOfPageBid: 0.5,
    highTopOfPageBid: 2,
    monthlySearches: [{ year: 2026, month: 1, search_volume: 120 }],
  });
  expect(mocks.adsSearchVolume).toHaveBeenCalledTimes(1);
});
