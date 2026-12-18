import type { BillingCustomerContext } from "@/server/billing/subscription";
import { createDataforseoClient } from "@/server/lib/dataforseo";
import {
  getAdsSearchVolumeTask,
  isAdsKeyword,
} from "@/server/lib/dataforseo/google-ads";
import { AppError } from "@/server/lib/errors";
import { SeoIntelligenceRepository as jobs } from "@/server/features/seo-intelligence/repository";

export async function queueBulkSearchVolume(
  input: {
    projectId: string;
    keywords: string[];
    locationCode: number;
    languageCode: string;
  },
  customer: BillingCustomerContext,
) {
  const keywords = [
    ...new Set(input.keywords.map((word) => word.trim().toLowerCase())),
  ];
  if (!keywords.length || keywords.some((word) => !isAdsKeyword(word)))
    throw new AppError("VALIDATION_ERROR");
  const id = crypto.randomUUID();
  await jobs.createApiJob({
    id,
    projectId: input.projectId,
    userId: customer.userId,
    endpoint: "Google Ads search volume",
    mode: "standard",
    requestCount: 1,
    estimateUsd: 0.06,
    requestData: JSON.stringify({
      keywords,
      locationCode: input.locationCode,
      languageCode: input.languageCode,
    }),
  });
  if (!(await jobs.markJobRunning(id, input.projectId, customer.userId)))
    throw new AppError("CONFLICT");
  try {
    const posted = await createDataforseoClient(
      customer,
    ).keywords.adsSearchVolumeTaskPost({
      keywords,
      locationCode: input.locationCode,
      languageCode: input.languageCode,
      creditFeature: "keyword_research",
    });
    await jobs.updateJob(id, {
      status: "queued",
      providerTaskIds: JSON.stringify([posted.taskId]),
      actualUsd: posted.costUsd,
    });
    return { jobId: id };
  } catch (error) {
    await jobs.updateJob(id, {
      status: "error",
      error: error instanceof Error ? error.message : "Task submission failed",
    });
    throw error;
  }
}

export async function pollBulkSearchVolume(
  projectId: string,
  jobId: string,
  customer: BillingCustomerContext,
) {
  const job = await jobs.getApiJob(jobId, projectId, customer.userId);
  if (
    !job ||
    job.endpoint !== "Google Ads search volume" ||
    job.status !== "queued"
  )
    throw new AppError("NOT_FOUND");
  const [taskId] = JSON.parse(job.providerTaskIds) as string[];
  if (!taskId) throw new AppError("INTERNAL_ERROR");
  const items = await getAdsSearchVolumeTask(taskId);
  if (items === null) return { pending: true as const };
  const { keywords } = JSON.parse(job.requestData) as { keywords: string[] };
  const rows = mapVolumeRows(keywords, items);
  await jobs.updateJob(jobId, {
    status: "complete",
    requestData: JSON.stringify({ ...JSON.parse(job.requestData), rows }),
  });
  return { pending: false as const, rows };
}

export async function listBulkSearchVolume(
  projectId: string,
  customer: BillingCustomerContext,
) {
  const list = await jobs.listApiJobs(projectId, customer.userId);
  const results = [];
  for (const entry of list.filter(
    (job) => job.endpoint === "Google Ads search volume",
  )) {
    let job = await jobs.getApiJob(entry.id, projectId, customer.userId);
    if (!job) continue;
    if (job.status === "queued") {
      const outcome = await pollBulkSearchVolume(projectId, job.id, customer);
      if (!outcome.pending)
        job = await jobs.getApiJob(entry.id, projectId, customer.userId);
    }
    if (!job) continue;
    const data = JSON.parse(job.requestData) as {
      locationCode: number;
      languageCode: string;
      rows?: ReturnType<typeof mapVolumeRows>;
    };
    results.push({
      id: job.id,
      mode: job.mode,
      status: job.status,
      locationCode: data.locationCode,
      languageCode: data.languageCode,
      rows: data.rows ?? null,
      createdAt: job.createdAt,
    });
  }
  return results;
}

function mapVolumeRows(
  keywords: string[],
  items: Awaited<ReturnType<typeof getAdsSearchVolumeTask>> & {},
) {
  const byKeyword = new Map(
    items
      .filter((item) => item.keyword)
      .map((item) => [item.keyword!.toLowerCase(), item]),
  );
  return keywords.map((keyword) => {
    const item = byKeyword.get(keyword);
    return {
      keyword,
      searchVolume: item?.search_volume ?? null,
      cpc: item?.cpc ?? null,
      competition:
        item?.competition_index == null ? null : item.competition_index / 100,
      competitionCategory: item?.competition ?? null,
      competitionIndex: item?.competition_index ?? null,
      lowTopOfPageBid: item?.low_top_of_page_bid ?? null,
      highTopOfPageBid: item?.high_top_of_page_bid ?? null,
      monthlySearches:
        item?.monthly_searches?.map((month) => ({
          year: month.year ?? null,
          month: month.month ?? null,
          search_volume: month.search_volume ?? null,
        })) ?? null,
    };
  });
}

export async function getBulkSearchVolume(
  input: {
    projectId: string;
    keywords: string[];
    locationCode: number;
    languageCode: string;
  },
  customer: BillingCustomerContext,
) {
  const keywords = [
    ...new Set(input.keywords.map((word) => word.trim().toLowerCase())),
  ];
  if (
    !keywords.length ||
    keywords.some((word) => !word || !isAdsKeyword(word))
  ) {
    throw new AppError("VALIDATION_ERROR");
  }
  const id = crypto.randomUUID();
  const requestData = {
    keywords,
    locationCode: input.locationCode,
    languageCode: input.languageCode,
  };
  await jobs.createApiJob({
    id,
    projectId: input.projectId,
    userId: customer.userId,
    endpoint: "Google Ads search volume",
    mode: "live",
    requestCount: 1,
    estimateUsd: 0.09,
    requestData: JSON.stringify(requestData),
  });
  if (!(await jobs.markJobRunning(id, input.projectId, customer.userId)))
    throw new AppError("CONFLICT");
  try {
    const items = await createDataforseoClient(
      customer,
    ).keywords.adsSearchVolume({
      ...requestData,
      creditFeature: "keyword_research",
    });
    const rows = mapVolumeRows(keywords, items);
    await jobs.updateJob(id, {
      status: "complete",
      requestData: JSON.stringify({ ...requestData, rows }),
    });
    return rows;
  } catch (error) {
    await jobs.updateJob(id, {
      status: "error",
      error: error instanceof Error ? error.message : "Live request failed",
    });
    throw error;
  }
}
