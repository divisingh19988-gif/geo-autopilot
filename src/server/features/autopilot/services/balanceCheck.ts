import { z } from "zod";
import { AlertService } from "@/server/features/alerts/services/AlertService";
import { AlertRepository } from "@/server/features/alerts/repositories/AlertRepository";
import { dataforseoGet } from "@/server/lib/dataforseo/core";
import { getOptionalEnvValue } from "@/server/lib/runtime-env";
import { AutopilotStateRepository } from "../repositories/AutopilotStateRepository";

// Once a day: how much is left on the DataForSEO account. An autopilot that
// runs out of balance fails quietly otherwise.

const userDataSchema = z.object({
  tasks: z
    .array(
      z.object({
        result: z
          .array(z.object({ money: z.object({ balance: z.number() }) }))
          .nullable(),
      }),
    )
    .min(1),
});

async function readBalance(): Promise<number | null> {
  // treg and the sandbox have no account balance to read.
  if (!(await getOptionalEnvValue("DATAFORSEO_API_KEY"))) return null;
  const base = await getOptionalEnvValue("DATAFORSEO_BASE_URL");
  if (base?.includes("sandbox")) return null;
  const response = userDataSchema.safeParse(
    await dataforseoGet("/v3/appendix/user_data"),
  );
  return response.success
    ? (response.data.tasks[0]?.result?.[0]?.money.balance ?? null)
    : null;
}

export async function checkDataforseoBalance(now: Date) {
  const balance = await readBalance();
  if (balance === null) return;
  await AutopilotStateRepository.update({
    lastBalanceCheckAt: now.toISOString(),
    lastBalanceUsd: balance,
  });
  for (const project of await AlertRepository.listEnabledChannels()) {
    const channel = await AlertRepository.getChannel(project.projectId);
    if (!channel || balance >= channel.balanceThresholdUsd) continue;
    await AlertService.raise({
      ...project,
      alerts: [
        {
          type: "dfs_balance_low",
          severity: balance <= 0 ? "critical" : "warning",
          title: `DataForSEO balance is low: ${balance.toFixed(2)} USD left`,
          body: "Top up your DataForSEO account, or tracking, research and drafts will start failing.",
          link: `/p/${project.projectId}/autopilot`,
          dedupeKey: `dfs_balance_low:${now.toISOString().slice(0, 10)}`,
        },
      ],
    });
  }
}
