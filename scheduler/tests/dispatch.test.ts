import assert from "node:assert/strict";
import test from "node:test";
import { resolveWorkflowsForCron } from "../src/dispatch.ts";

test("maps daily and saturday cron schedules accurately", () => {
  const saturdayMs = Date.UTC(2026, 11, 5, 20, 47, 0);
  const sundayMs = Date.UTC(2026, 11, 6, 20, 47, 0);

  assert.deepEqual(resolveWorkflowsForCron("23 4 * * *", saturdayMs), ["refresh_oauth.yml"]);
  assert.deepEqual(resolveWorkflowsForCron("17 6 * * *", saturdayMs), ["daily_short.yml"]);
  assert.deepEqual(resolveWorkflowsForCron("17 7 * * 6", saturdayMs), ["weekly_deep_dive.yml"]);
  assert.deepEqual(resolveWorkflowsForCron("47 20 * * *", saturdayMs), [
    "post_publish_comments.yml",
  ]);
  assert.deepEqual(resolveWorkflowsForCron("47 20 * * *", sundayMs), [
    "post_publish_comments.yml",
    "weekly_maintenance.yml",
  ]);
  assert.deepEqual(resolveWorkflowsForCron("99 * * * *", saturdayMs), []);
});
