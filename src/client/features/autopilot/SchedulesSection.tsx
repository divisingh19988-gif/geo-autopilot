import { queryOptions, useMutation, useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { Btn, Switch } from "@/client/components/optic";
import { Note, Row, Section } from "@/client/features/settings/optic/layout";
import { getStandardErrorMessage } from "@/client/lib/error-messages";
import {
  getAutopilotSchedules,
  saveAuditSchedule,
  saveBacklinkMonitoring,
} from "@/serverFunctions/autopilot";
import { formatWhen, useRefreshAutopilot } from "./queries";

const schedulesOptions = (projectId: string) =>
  queryOptions({
    queryKey: ["autopilot", projectId, "schedules"],
    queryFn: () => getAutopilotSchedules({ data: { projectId } }),
    staleTime: 0,
  });

/** Recurring site audits and weekly backlink checks, with their alerts. */
export function SchedulesSection({
  projectId,
  canManage,
}: {
  projectId: string;
  canManage: boolean;
}) {
  const refresh = useRefreshAutopilot(projectId);
  const { data } = useQuery(schedulesOptions(projectId));
  const audit = data?.audit ?? null;
  const backlinks = data?.backlinks ?? null;
  const onError = (error: Error) =>
    toast.error("Couldn't save", {
      description: getStandardErrorMessage(error),
    });

  const auditMutation = useMutation({
    mutationFn: (input: {
      enabled: boolean;
      interval?: "weekly" | "monthly";
    }) => saveAuditSchedule({ data: { projectId, ...input } }),
    onSuccess: (_result, input) =>
      toast.success(
        input.enabled ? "Scheduled audits are on" : "Scheduled audits are off",
      ),
    onError,
    onSettled: () => void refresh(),
  });
  const backlinkMutation = useMutation({
    mutationFn: (enabled: boolean) =>
      saveBacklinkMonitoring({ data: { projectId, enabled } }),
    onSuccess: (_result, enabled) =>
      toast.success(
        enabled ? "Backlink monitoring is on" : "Backlink monitoring is off",
      ),
    onError,
    onSettled: () => void refresh(),
  });
  const interval = audit?.interval ?? "weekly";

  return (
    <Section
      id="schedules"
      title="Scheduled checks"
      description="Audits and backlink checks that run on their own. Changes show up in your alerts and in the weekly digest."
    >
      <Row
        label="Site audit"
        description={
          audit?.enabled && audit.nextRunAt
            ? `Runs ${interval}, up to ${audit.maxPages} pages. Next: ${formatWhen(audit.nextRunAt)}.`
            : "Crawl the site on a schedule and get an alert when new critical issues appear."
        }
      >
        <Switch
          checked={audit?.enabled ?? false}
          disabled={!canManage || auditMutation.isPending}
          onCheckedChange={(enabled) =>
            auditMutation.mutate({ enabled, interval })
          }
          aria-label="Scheduled site audit"
        />
      </Row>
      {audit?.enabled ? (
        <Row label="How often" description="Weekly catches problems sooner.">
          <span className="o-ws-pair">
            {(["weekly", "monthly"] as const).map((option) => (
              <Btn
                key={option}
                variant={option === interval ? "primary" : "secondary"}
                disabled={!canManage || auditMutation.isPending}
                onClick={() =>
                  auditMutation.mutate({ enabled: true, interval: option })
                }
              >
                {option === "weekly" ? "Weekly" : "Monthly"}
              </Btn>
            ))}
          </span>
        </Row>
      ) : null}
      {audit?.lastSkipReason ? (
        <Note tone="warn">
          Last scheduled audit didn't start: {audit.lastSkipReason}
        </Note>
      ) : null}

      <Row
        label="Backlink monitoring"
        description={
          backlinks?.enabled && backlinks.nextRunAt
            ? `Checks referring domains weekly. Next: ${formatWhen(backlinks.nextRunAt)}.`
            : "Check referring domains every week and alert on domains gained or lost. About 0.02 to 0.05 USD a week on DataForSEO."
        }
      >
        <Switch
          checked={backlinks?.enabled ?? false}
          disabled={!canManage || backlinkMutation.isPending}
          onCheckedChange={(enabled) => backlinkMutation.mutate(enabled)}
          aria-label="Backlink monitoring"
        />
      </Row>
      {backlinks?.lastSkipReason ? (
        <Note tone="warn">
          Last backlink check failed: {backlinks.lastSkipReason}
        </Note>
      ) : null}
      {canManage ? null : (
        <Note>Only owners and admins can change scheduled checks.</Note>
      )}
    </Section>
  );
}
