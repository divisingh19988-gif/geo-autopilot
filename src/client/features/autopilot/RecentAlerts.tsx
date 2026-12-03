import {
  BellSimpleIcon,
  InfoIcon,
  WarningCircleIcon,
  WarningIcon,
} from "@phosphor-icons/react";
import { SectionMessage } from "@/client/components/optic";
import { Section } from "@/client/features/settings/optic/layout";
import { timeAgo, type AutopilotOverview } from "./queries";

type AlertEvent = AutopilotOverview["events"][number];

const SEVERITY = {
  info: { icon: InfoIcon, className: "text-[var(--o-ink-2)]", label: "Info" },
  warning: {
    icon: WarningIcon,
    className: "text-[var(--o-warn)]",
    label: "Warning",
  },
  critical: {
    icon: WarningCircleIcon,
    className: "text-[var(--o-bad)]",
    label: "Critical",
  },
} as const;

function delivery(event: AlertEvent) {
  if (event.sentAt) return "Sent to Slack";
  if (event.sendError) return `Not sent: ${event.sendError}`;
  return "Not sent to Slack";
}

/** The latest alerts the autopilot raised, sent or not. */
export function RecentAlerts({ events }: { events: AlertEvent[] }) {
  return (
    <Section id="alerts" title="Recent alerts">
      {events.length === 0 ? (
        <SectionMessage icon={BellSimpleIcon} title="No alerts yet" compact>
          New drafts, failures and ranking changes show up here.
        </SectionMessage>
      ) : (
        <ul className="divide-y divide-[var(--o-line)]">
          {events.map((event) => {
            const severity = SEVERITY[event.severity];
            const Icon = severity.icon;
            // Links are app paths like /p/{projectId}/rank-tracking.
            const link = event.link?.startsWith("/") ? event.link : null;
            return (
              <li key={event.id} className="flex gap-3 py-3">
                <Icon
                  aria-label={severity.label}
                  className={`mt-0.5 size-4 shrink-0 ${severity.className}`}
                />
                <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <div className="flex flex-wrap items-baseline justify-between gap-x-4">
                    {link ? (
                      <a className="o-ws-link min-w-0 break-words" href={link}>
                        {event.title}
                      </a>
                    ) : (
                      <span className="min-w-0 break-words">{event.title}</span>
                    )}
                    <span className="o-ws-faint text-xs">
                      {timeAgo(event.createdAt)}
                    </span>
                  </div>
                  {event.body ? (
                    <p className="o-ws-muted text-xs">{event.body}</p>
                  ) : null}
                  <p
                    className={
                      event.sendError
                        ? "text-xs text-[var(--o-bad)]"
                        : "o-ws-faint text-xs"
                    }
                  >
                    {delivery(event)}
                  </p>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </Section>
  );
}
