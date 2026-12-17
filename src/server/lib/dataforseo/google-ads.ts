import { dataforseoGet, dataforseoPost } from "@/server/lib/dataforseo/core";
import { AppError } from "@/server/lib/errors";
export { isAdsKeyword } from "@/shared/google-ads-keywords";
import type { LabsMonthlySearch } from "@/server/lib/dataforseo/labs";
import {
  assertOk,
  buildTaskBilling,
  isTaskInProgress,
  DataforseoChargedTaskError,
  type DataforseoApiResponse,
  type DataforseoTaskLike,
} from "@/server/lib/dataforseo/envelope";

// Google Ads keyword data for countries DataForSEO Labs doesn't cover (see
// docs/maintainers/specs/0004-keyword-data-source-routing.md). Flat-priced per request; items
// carry volume / CPC / competition but no keyword difficulty or intent.
export interface AdsKeywordItem {
  keyword?: string | null;
  search_volume?: number | null;
  cpc?: number | null;
  /** "LOW" | "MEDIUM" | "HIGH" bucket (Labs reports a 0-1 ratio instead). */
  competition?: string | null;
  /** 0-100 competition scale; the app stores a 0-1 ratio. */
  competition_index?: number | null;
  low_top_of_page_bid?: number | null;
  high_top_of_page_bid?: number | null;
  monthly_searches?: LabsMonthlySearch[] | null;
  [key: string]: unknown;
}
export type AdsKeywordIdeaItem = AdsKeywordItem;

type KeywordsDataTask<T> = DataforseoTaskLike & { result?: T[] };

export async function postAdsSearchVolume(input: {
  keywords: string[];
  locationCode: number;
  languageCode: string;
}): Promise<DataforseoApiResponse<{ taskId: string; costUsd: number }>> {
  const response = await dataforseoPost<KeywordsDataTask<AdsKeywordItem>>(
    "/v3/keywords_data/google_ads/search_volume/task_post",
    [
      {
        keywords: input.keywords,
        location_code: input.locationCode,
        language_code: input.languageCode,
      },
    ],
  );
  const task = assertOk(response, { okTaskStatusCode: 20100 });
  const billing = buildTaskBilling(task);
  if (typeof task.id !== "string" || !task.id)
    throw new DataforseoChargedTaskError("Missing DataForSEO task ID", billing);
  return { data: { taskId: task.id, costUsd: billing.costUsd }, billing };
}

export async function getAdsSearchVolumeTask(
  taskId: string,
): Promise<AdsKeywordItem[] | null> {
  const response = await dataforseoGet<KeywordsDataTask<AdsKeywordItem>>(
    `/v3/keywords_data/google_ads/search_volume/task_get/${encodeURIComponent(taskId)}`,
  );
  const task = response?.tasks?.[0];
  if (response?.status_code !== 20000 || !task)
    throw new AppError(
      "UPSTREAM_UNAVAILABLE",
      "Could not retrieve search volume task.",
    );
  if (isTaskInProgress(task)) return null;
  return taskItems(assertOk(response));
}

function taskItems<T>(task: KeywordsDataTask<T>): T[] {
  // keywords_data tasks return keyword items directly in `result` (no nested
  // `items` wrapper like Labs).
  return task.result ?? [];
}

// Google Ads fails the whole search_volume task when one keyword has one of
// these symbols or an emoji, is longer than 80 characters, or has more than
// 10 words.

export async function fetchAdsSearchVolume(input: {
  keywords: string[];
  locationCode: number;
  languageCode: string;
  /**
   * Canonical DataForSEO location_name (e.g. "Pittsburgh,Pennsylvania,United
   * States"). Google Ads accepts any geotarget, so this scopes volume / CPC /
   * competition to a city or region instead of the whole country.
   */
  locationName?: string;
}): Promise<DataforseoApiResponse<AdsKeywordItem[]>> {
  const locationParams = input.locationName
    ? { location_name: input.locationName }
    : { location_code: input.locationCode };
  const response = await dataforseoPost<KeywordsDataTask<AdsKeywordItem>>(
    "/v3/keywords_data/google_ads/search_volume/live",
    [
      {
        keywords: input.keywords,
        ...locationParams,
        language_code: input.languageCode,
      },
    ],
  );
  const task = assertOk(response);
  return {
    data: taskItems(task),
    billing: buildTaskBilling(task),
  };
}

export async function fetchAdsKeywordIdeas(input: {
  keyword: string;
  locationCode: number;
  languageCode: string;
  limit: number;
}): Promise<DataforseoApiResponse<AdsKeywordIdeaItem[]>> {
  const response = await dataforseoPost<KeywordsDataTask<AdsKeywordIdeaItem>>(
    "/v3/keywords_data/google_ads/keywords_for_keywords/live",
    [
      {
        keywords: [input.keyword],
        location_code: input.locationCode,
        language_code: input.languageCode,
        sort_by: "search_volume",
      },
    ],
  );
  const task = assertOk(response);
  // The endpoint has no limit parameter (it can return thousands of
  // suggestions for one flat fee); truncate to what the caller asked for.
  return {
    data: taskItems(task).slice(0, input.limit),
    billing: buildTaskBilling(task),
  };
}
