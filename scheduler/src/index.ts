import { CRON_SCHEDULE_DESCRIPTIONS, resolveWorkflowsForCron } from "./dispatch.js";

async function dispatchGitHubWorkflow(params: {
  owner: string;
  repo: string;
  ref: string;
  workflowFile: string;
  token: string;
}): Promise<{ workflowFile: string; status: number }> {
  const url = `https://api.github.com/repos/${params.owner}/${params.repo}/actions/workflows/${params.workflowFile}/dispatches`;
  const response = await fetch(url, {
    method: "POST",
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${params.token}`,
      "Content-Type": "application/json",
      "User-Agent": "american-markup-cron-dispatcher/1.0",
      "X-GitHub-Api-Version": "2022-11-28",
    },
    body: JSON.stringify({ ref: params.ref }),
  });

  if (response.body) {
    await response.body.cancel();
  }

  return { workflowFile: params.workflowFile, status: response.status };
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (request.method !== "GET" || (url.pathname !== "/" && url.pathname !== "/health")) {
      return Response.json({ ok: false, error: "Not found" }, { status: 404 });
    }

    return Response.json({
      ok: true,
      service: "american-markup-cron-dispatcher",
      repository: `${env.GITHUB_OWNER}/${env.GITHUB_REPO}`,
      ref: env.GITHUB_REF,
      schedules: CRON_SCHEDULE_DESCRIPTIONS,
    });
  },

  async scheduled(controller: ScheduledController, env: Env): Promise<void> {
    const workflows = resolveWorkflowsForCron(controller.cron, controller.scheduledTime);
    if (workflows.length === 0) {
      console.error(
        JSON.stringify({
          event: "cron_unmapped",
          cron: controller.cron,
          scheduledTime: new Date(controller.scheduledTime).toISOString(),
        })
      );
      return;
    }

    const failures: string[] = [];
    for (const workflowFile of workflows) {
      const result = await dispatchGitHubWorkflow({
        owner: env.GITHUB_OWNER,
        repo: env.GITHUB_REPO,
        ref: env.GITHUB_REF,
        workflowFile,
        token: env.GITHUB_DISPATCH_TOKEN,
      });

      const ok = result.status >= 200 && result.status < 300;
      const logPayload = {
        event: ok ? "workflow_dispatched" : "workflow_dispatch_failed",
        cron: controller.cron,
        scheduledTime: new Date(controller.scheduledTime).toISOString(),
        workflowFile: result.workflowFile,
        status: result.status,
      };
      if (ok) {
        console.log(JSON.stringify(logPayload));
      } else {
        console.error(JSON.stringify(logPayload));
        failures.push(`${result.workflowFile}:${result.status}`);
      }
    }

    if (failures.length > 0) {
      throw new Error(`GitHub workflow_dispatch failed for: ${failures.join(", ")}`);
    }
  },
} satisfies ExportedHandler<Env>;
