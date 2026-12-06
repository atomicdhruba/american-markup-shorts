export const CRON_SCHEDULE_DESCRIPTIONS: Record<string, string> = {
  "23 4 * * *": "Daily OAuth Canary (04:23 UTC)",
  "17 6 * * *": "Daily US Tech Short (06:17 UTC)",
  "17 7 * * 6": "Weekly US Deep Dive 16:9 (Saturday 07:17 UTC)",
  "17 18 * * *": "Daily Pinned Comments + Sunday Maintenance (18:17 UTC)",
};

export function resolveWorkflowsForCron(cron: string, scheduledTimeMs: number): string[] {
  const normalized = cron.trim();
  if (normalized === "23 4 * * *") {
    return ["refresh_oauth.yml"];
  }
  if (normalized === "17 6 * * *") {
    return ["daily_short.yml"];
  }
  if (normalized === "17 7 * * 6") {
    return ["weekly_deep_dive.yml"];
  }
  if (normalized === "17 18 * * *") {
    const isSundayUtc = new Date(scheduledTimeMs).getUTCDay() === 0;
    return isSundayUtc
      ? ["post_publish_comments.yml", "weekly_maintenance.yml"]
      : ["post_publish_comments.yml"];
  }
  return [];
}
