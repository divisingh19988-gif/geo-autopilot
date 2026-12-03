import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { useMutation } from "@tanstack/react-query";
import {
  CheckCircleIcon,
  PauseIcon,
  PencilSimpleLineIcon,
  PlayIcon,
  PowerIcon,
  XCircleIcon,
} from "@phosphor-icons/react";
import { toast } from "sonner";
import { Btn } from "@/client/components/optic";
import { Note, Row, Section } from "@/client/features/settings/optic/layout";
import { getStandardErrorMessage } from "@/client/lib/error-messages";
import {
  runAutopilotNow,
  saveAutopilotSettings,
} from "@/serverFunctions/autopilot";
import {
  unwrap,
  formatWhen,
  timeAgo,
  usd,
  useRefreshAutopilot,
  type AutopilotOverview,
} from "./queries";

type Change = { enabled?: boolean; paused?: boolean };

function changeMessage(change: Change) {
  if (change.enabled === true) return "Autopilot is on";
  if (change.enabled === false) return "Autopilot is off";
  return change.paused ? "Autopilot paused" : "Autopilot resumed";
}

/** On, off and paused, the scheduler's health, spend and the draft counts. */
export function StatusSection({
  projectId,
  overview,
}: {
  projectId: string;
  overview: AutopilotOverview;
}) {
  const refresh = useRefreshAutopilot(projectId);
  const { settings, counts } = overview;
  const enabled = settings?.enabled ?? false;
  const paused = settings?.paused ?? false;
  const missing = overview.readiness.filter(
    (check) => check.required && !check.ok,
  );
  const blocked = overview.disabledByOperator || missing.length > 0;

  const saveMutation = useMutation({
    mutationFn: (change: Change) =>
      saveAutopilotSettings({ data: { projectId, ...change } }).then(unwrap),
    onSuccess: (_result, change) => toast.success(changeMessage(change)),
    onError: (error, change) => {
      // The server sends only an error code, so name the open checks here.
      toast.error(
        change.enabled ? "Couldn't turn the autopilot on" : "Couldn't save",
        {
          description:
            change.enabled && missing.length > 0
              ? `Still missing: ${missing.map((check) => check.label.toLowerCase()).join("; ")}.`
              : getStandardErrorMessage(error),
        },
      );
    },
    onSettled: () => void refresh(),
  });

  const runMutation = useMutation({
    mutationFn: () => runAutopilotNow({ data: { projectId } }).then(unwrap),
    onSuccess: () =>
      toast.success("Writing one draft now", {
        description:
          "It shows up in the review queue when it's ready. That can take a few minutes.",
      }),
    onSettled: () => void refresh(),
  });

  const state = !enabled ? "Off" : paused ? "Paused" : "On";
  const tone = !enabled ? undefined : paused ? "warn" : "ok";
  const budget = settings?.monthlyBudgetUsd ?? 20;
  const pending = saveMutation.isPending;

  return (
    <Section
      id="status"
      title="Status"
      description="The autopilot picks a topic, researches it, writes a draft and puts it in your CMS. Nothing goes live until you approve it."
      actions={
        overview.canManage ? (
          <>
            <Btn
              size="sm"
              icon={<PencilSimpleLineIcon aria-hidden />}
              disabled={blocked}
              pending={runMutation.isPending}
              onClick={() => runMutation.mutate()}
            >
              Write one now
            </Btn>
            {enabled ? (
              <Btn
                size="sm"
                icon={
                  paused ? <PlayIcon aria-hidden /> : <PauseIcon aria-hidden />
                }
                disabled={pending}
                onClick={() => saveMutation.mutate({ paused: !paused })}
              >
                {paused ? "Resume" : "Pause"}
              </Btn>
            ) : null}
            <Btn
              size="sm"
              variant={enabled ? "secondary" : "primary"}
              icon={<PowerIcon aria-hidden />}
              disabled={!enabled && blocked}
              pending={pending}
              onClick={() => saveMutation.mutate({ enabled: !enabled })}
            >
              {enabled ? "Turn off" : "Turn on"}
            </Btn>
          </>
        ) : null
      }
    >
      {overview.disabledByOperator ? (
        <Note tone="bad">
          The autopilot is turned off for this whole install
          (AUTOPILOT_DISABLED). Nothing will be written until the operator turns
          it back on.
        </Note>
      ) : null}
      {overview.schedulerStale ? (
        <Note tone="warn">
          The scheduler hasn&rsquo;t run in over 30 minutes, so nothing new will
          be written. Check that the Docker stack is running.
        </Note>
      ) : null}
      {!overview.canManage ? (
        <Note>
          Only owners and admins can change the autopilot or approve drafts. You
          can still see everything here.
        </Note>
      ) : !enabled && missing.length > 0 ? (
        <Note>Finish the required checks under Readiness to turn it on.</Note>
      ) : null}

      <Counts counts={counts} />

      <Row label="State">
        <span className="o-ws-status" data-tone={tone}>
          {state}
        </span>
      </Row>
      <Row label="Last scheduler run">
        <span className="o-ws-muted">
          {overview.lastTickAt ? timeAgo(overview.lastTickAt) : "Never"}
        </span>
      </Row>
      <Row
        label="Spent this month"
        description="Model costs for research and writing."
      >
        <span className="o-ws-muted">
          {usd(overview.spentThisMonthUsd)} of {usd(budget)}
        </span>
      </Row>
      <Row label="Next draft">
        <span className="o-ws-muted">
          {enabled && !paused && settings?.nextRunAt
            ? formatWhen(settings.nextRunAt)
            : "Not scheduled"}
        </span>
      </Row>
      {settings?.lastSkipReason ? (
        <Row label="Last skipped because">
          <span className="o-ws-muted">{settings.lastSkipReason}</span>
        </Row>
      ) : null}
    </Section>
  );
}

const COUNTS = [
  { status: "in_cms_draft", label: "Waiting for review" },
  { status: "scheduled", label: "Scheduled" },
  { status: "published", label: "Published" },
  { status: "failed", label: "Failed" },
] as const;

function Counts({ counts }: { counts: Record<string, number> }) {
  return (
    <dl className="grid grid-cols-2 gap-3 py-3 sm:grid-cols-4">
      {COUNTS.map(({ status, label }) => (
        <div key={status} className="flex flex-col gap-1">
          <dt className="o-ws-faint text-xs">{label}</dt>
          <dd className="text-xl font-semibold tabular-nums">
            {counts[status] ?? 0}
          </dd>
        </div>
      ))}
    </dl>
  );
}

/** What each check needs and where to fix it. */
function howToFix(id: string, projectId: string): ReactNode {
  switch (id) {
    case "website":
      return (
        <Link
          className="o-ws-link"
          to="/p/$projectId/settings"
          params={{ projectId }}
        >
          Add it in project settings
        </Link>
      );
    case "writing_preferences":
    case "positioning":
      return (
        <Link
          className="o-ws-link"
          to="/p/$projectId/context"
          params={{ projectId }}
        >
          Write it on the Context page
        </Link>
      );
    case "author":
      return (
        <a className="o-ws-link" href="#autopilot-settings">
          Add it under Settings below
        </a>
      );
    case "cms":
      return (
        <a className="o-ws-link" href="#cms">
          Connect it below
        </a>
      );
    case "slack":
      return (
        <a className="o-ws-link" href="#slack">
          Connect Slack below
        </a>
      );
    default:
      return "Set it in the server's environment, then restart.";
  }
}

/** Each check the server runs before the autopilot may write. */
export function ReadinessSection({
  projectId,
  overview,
}: {
  projectId: string;
  overview: AutopilotOverview;
}) {
  const done = overview.readiness.filter((check) => check.ok).length;
  return (
    <Section
      id="readiness"
      title="Readiness"
      count={`${done}/${overview.readiness.length}`}
      description="Required checks have to pass before the autopilot can turn on."
    >
      {overview.readiness.map((check) => (
        <Row
          key={check.id}
          label={
            <>
              {check.label}
              {check.required ? null : (
                <span className="o-ws-opt">optional</span>
              )}
            </>
          }
          description={check.ok ? undefined : howToFix(check.id, projectId)}
        >
          <span
            className="o-ws-keystatus"
            data-tone={check.ok ? "ok" : check.required ? "bad" : undefined}
          >
            {check.ok ? (
              <CheckCircleIcon aria-hidden />
            ) : (
              <XCircleIcon aria-hidden />
            )}
            {check.ok ? "Done" : check.required ? "Missing" : "Not set"}
          </span>
        </Row>
      ))}
    </Section>
  );
}
