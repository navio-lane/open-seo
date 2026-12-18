import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/client/components/ui/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/client/components/ui/card";
import { Textarea } from "@/client/components/ui/textarea";
import { LocationSelect } from "@/client/components/LocationSelect";
import { FormDialog } from "@/client/components/FormDialog";
import { exportRows } from "@/client/lib/exportRows";
import { getStandardErrorMessage } from "@/client/lib/error-messages";
import {
  bulkSearchVolume,
  queueSearchVolume,
  listSearchVolumeJobs,
} from "@/serverFunctions/keywords";
import {
  getLanguageCode,
  getLanguageOptions,
} from "@/shared/keyword-locations";
import { isAdsKeyword } from "@/shared/google-ads-keywords";

const UNITED_KINGDOM_LOCATION_CODE = 2826;

type VolumeRow = Awaited<ReturnType<typeof bulkSearchVolume>>[number];

function exportVolumeRows(
  rows: VolumeRow[],
  locationCode: number,
  languageCode: string,
) {
  return exportRows({
    format: "csv",
    feature: "bulk_search_volume",
    filename: "search-volumes",
    headers: [
      "Keyword",
      "Search volume",
      "CPC (USD)",
      "Competition (0–1)",
      "Competition category",
      "Competition index (0–100)",
      "Low top-of-page bid (USD)",
      "High top-of-page bid (USD)",
      "Monthly searches",
      "Location code",
      "Language",
    ],
    rows: rows.map((row) => [
      row.keyword,
      row.searchVolume ?? "",
      row.cpc ?? "",
      row.competition ?? "",
      row.competitionCategory ?? "",
      row.competitionIndex ?? "",
      row.lowTopOfPageBid ?? "",
      row.highTopOfPageBid ?? "",
      row.monthlySearches
        ?.map(
          (month) =>
            `${month.year ?? ""}-${String(month.month ?? "").padStart(2, "0")}: ${month.search_volume ?? ""}`,
        )
        .join("; ") ?? "",
      locationCode,
      languageCode,
    ]),
  });
}

export function BulkSearchVolume({ projectId }: { projectId: string }) {
  const [text, setText] = useState("");
  const [locationCode, setLocationCode] = useState(
    UNITED_KINGDOM_LOCATION_CODE,
  );
  const [languageCode, setLanguageCode] = useState(
    getLanguageCode(UNITED_KINGDOM_LOCATION_CODE),
  );
  const [confirm, setConfirm] = useState(false);
  const [mode, setMode] = useState<"standard" | "live">("standard");
  const [showJobs, setShowJobs] = useState(true);
  const jobs = useQuery({
    queryKey: ["bulkSearchVolumeJobs", projectId],
    queryFn: () => listSearchVolumeJobs({ data: { projectId } }),
    enabled: showJobs,
    refetchInterval: (query) =>
      query.state.data?.some((job) => job.status === "queued") ? 15000 : false,
    retry: false,
  });
  const [result, setResult] = useState<{
    locationCode: number;
    languageCode: string;
    rows: Awaited<ReturnType<typeof bulkSearchVolume>>;
  } | null>(null);
  const keywords = [
    ...new Set(
      text
        .split(/[\n,]/)
        .map((word) => word.trim().toLowerCase())
        .filter(Boolean),
    ),
  ];
  const invalid = keywords.filter((word) => !isAdsKeyword(word));
  const valid =
    keywords.length > 0 && keywords.length <= 1000 && invalid.length === 0;
  const mutation = useMutation({
    mutationFn: (input: {
      keywords: string[];
      locationCode: number;
      languageCode: string;
    }) => bulkSearchVolume({ data: { projectId, ...input } }),
    onSuccess: (rows, input) => {
      setResult({ ...input, rows });
      setShowJobs(true);
      void jobs.refetch();
    },
    onError: (error) =>
      toast.error(
        getStandardErrorMessage(error, "Search volume lookup failed."),
      ),
  });
  const queue = useMutation({
    mutationFn: (input: {
      keywords: string[];
      locationCode: number;
      languageCode: string;
    }) => queueSearchVolume({ data: { projectId, ...input } }),
    onSuccess: () => {
      setShowJobs(true);
      void jobs.refetch();
      toast.success("Search volume task queued");
    },
    onError: (error) =>
      toast.error(
        getStandardErrorMessage(error, "Could not queue search volume."),
      ),
  });
  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle>Bulk search volume</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <p className="text-sm text-muted-foreground">
            Paste up to 1,000 keywords, one per line or separated by commas.
            Each keyword can contain up to 10 words and 80 characters.
          </p>
          <Textarea
            aria-label="Keywords to measure"
            placeholder={"best blender\nworth buying"}
            rows={8}
            value={text}
            onChange={(event) => setText(event.target.value)}
          />
          <div className="flex flex-wrap items-center gap-3">
            <LocationSelect
              value={locationCode}
              className="w-56"
              onChange={(code) => {
                setLocationCode(code);
                setLanguageCode(getLanguageCode(code));
              }}
            />
            <select
              aria-label="Language"
              className="rounded-lg border border-input bg-background px-3 py-2"
              value={languageCode}
              onChange={(event) => setLanguageCode(event.target.value)}
            >
              {getLanguageOptions(locationCode).map((option) => (
                <option key={option.code} value={option.code}>
                  {option.label}
                </option>
              ))}
            </select>
            <select
              aria-label="Request mode"
              className="rounded-lg border border-input bg-background px-3 py-2"
              value={mode}
              onChange={(event) =>
                setMode(event.target.value as "standard" | "live")
              }
            >
              <option value="standard">Standard queue — $0.06</option>
              <option value="live">Live — $0.09</option>
            </select>
            <Button
              disabled={!valid || mutation.isPending || queue.isPending}
              onClick={() => setConfirm(true)}
            >
              {mutation.isPending
                ? "Looking up volumes…"
                : "Get search volumes"}
            </Button>
          </div>
          <p className="text-sm text-muted-foreground">
            {keywords.length.toLocaleString()} unique keywords
            {keywords.length > 1000 ? " · Maximum 1,000" : ""}
          </p>
          {invalid.length > 0 && (
            <p role="alert" className="text-sm text-destructive">
              {invalid.length} keyword(s) contain unsupported characters or
              exceed the length limit. Edit them before searching.
            </p>
          )}
        </CardContent>
      </Card>
      {confirm && (
        <FormDialog
          title="Confirm search volume request"
          onClose={() => setConfirm(false)}
          actions={
            <>
              <Button variant="outline" onClick={() => setConfirm(false)}>
                Cancel
              </Button>
              <Button
                onClick={() => {
                  setConfirm(false);
                  const input = { keywords, locationCode, languageCode };
                  if (mode === "standard") queue.mutate(input);
                  else mutation.mutate(input);
                }}
              >
                Confirm and fetch
              </Button>
            </>
          }
        >
          <p className="text-sm">
            Fetch volumes for {keywords.length.toLocaleString()} keywords from
            Google Ads via DataForSEO?{" "}
            {mode === "standard"
              ? "The provider charges $0.06 for this queued task. Results may take hours."
              : "The provider charges $0.09 for this live request."}
          </p>
        </FormDialog>
      )}
      <Button variant="outline" onClick={() => setShowJobs((value) => !value)}>
        {showJobs ? "Hide saved requests" : "Show saved requests"}
      </Button>
      {showJobs && (
        <Card>
          <CardHeader>
            <CardTitle>Saved search volume requests</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {jobs.isError && (
              <p role="alert">Could not retrieve queued requests.</p>
            )}
            <Button variant="outline" onClick={() => void jobs.refetch()}>
              Refresh status
            </Button>
            {jobs.data?.map((job) => (
              <div
                key={job.id}
                className="flex flex-wrap items-center gap-3 border-t border-border py-2"
              >
                <span>
                  {job.createdAt} · {job.mode} · {job.status}
                </span>
                {job.rows && (
                  <Button
                    variant="outline"
                    onClick={() =>
                      setResult({
                        rows: job.rows!,
                        locationCode: job.locationCode,
                        languageCode: job.languageCode,
                      })
                    }
                  >
                    View results
                  </Button>
                )}
                {job.rows && (
                  <Button
                    variant="outline"
                    onClick={() =>
                      void exportVolumeRows(
                        job.rows!,
                        job.locationCode,
                        job.languageCode,
                      )
                    }
                  >
                    Export CSV
                  </Button>
                )}
              </div>
            ))}
          </CardContent>
        </Card>
      )}
      {result && (
        <Card>
          <CardHeader>
            <CardTitle>Search volume results</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <p className="text-sm text-muted-foreground">
              {result.rows.length.toLocaleString()} keywords · Location{" "}
              {result.locationCode} · {result.languageCode}. A dash means Google
              returned no data.
            </p>
            <Button
              variant="outline"
              onClick={() =>
                void exportVolumeRows(
                  result.rows,
                  result.locationCode,
                  result.languageCode,
                )
              }
            >
              Export CSV
            </Button>
            <div className="max-h-[32rem] overflow-auto">
              <table className="w-full text-left text-sm">
                <thead className="sticky top-0 bg-background">
                  <tr>
                    <th className="p-2">Keyword</th>
                    <th className="p-2">Volume</th>
                    <th className="p-2">CPC</th>
                    <th className="p-2">Competition</th>
                    <th className="p-2">Competition category</th>
                    <th className="p-2">Index (0–100)</th>
                    <th className="p-2">Low bid (USD)</th>
                    <th className="p-2">High bid (USD)</th>
                    <th className="p-2">Monthly searches</th>
                  </tr>
                </thead>
                <tbody>
                  {result.rows.map((row) => (
                    <tr key={row.keyword} className="border-t border-border">
                      <td className="p-2">{row.keyword}</td>
                      <td className="p-2">
                        {row.searchVolume?.toLocaleString() ?? "—"}
                      </td>
                      <td className="p-2">{row.cpc?.toFixed(2) ?? "—"}</td>
                      <td className="p-2">
                        {row.competition?.toFixed(2) ?? "—"}
                      </td>
                      <td className="p-2">{row.competitionCategory ?? "—"}</td>
                      <td className="p-2">{row.competitionIndex ?? "—"}</td>
                      <td className="p-2">{row.lowTopOfPageBid ?? "—"}</td>
                      <td className="p-2">{row.highTopOfPageBid ?? "—"}</td>
                      <td className="p-2">
                        {row.monthlySearches?.length
                          ? row.monthlySearches
                              .map(
                                (month) =>
                                  `${month.year ?? ""}-${String(month.month ?? "").padStart(2, "0")}: ${month.search_volume ?? "—"}`,
                              )
                              .join(", ")
                          : "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      )}
    </>
  );
}
