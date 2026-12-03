import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import {
  ArrowSquareOutIcon,
  CaretRightIcon,
  CheckCircleIcon,
  CheckIcon,
  NotePencilIcon,
  TrayIcon,
  WarningIcon,
  XCircleIcon,
  XIcon,
} from "@phosphor-icons/react";
import { toast } from "sonner";
import { Btn, btnClass, SectionMessage } from "@/client/components/optic";
import { SafeExternalLink } from "@/client/components/SafeExternalLink";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/client/components/ui/collapsible";
import {
  GhostRows,
  LoadError,
  Note,
  Section,
} from "@/client/features/settings/optic/layout";
import { safeHttpUrl } from "@/shared/safe-url";
import { approveContentItem } from "@/serverFunctions/autopilot";
import { RejectDialog } from "./RejectDialog";
import {
  unwrap,
  contentQueueOptions,
  formatWhen,
  usd,
  useRefreshAutopilot,
  type ContentQueueItem,
  type ContentStatus,
} from "./queries";

// Drafts waiting for a decision first, then the pipeline in order.
const GROUPS: { status: ContentStatus; label: string }[] = [
  { status: "in_cms_draft", label: "Waiting for your review" },
  { status: "drafted", label: "Drafted, not in the CMS yet" },
  { status: "researching", label: "Researching" },
  { status: "queued", label: "Up next" },
  { status: "approved", label: "Approved" },
  { status: "scheduled", label: "Scheduled" },
  { status: "published", label: "Published" },
  { status: "failed", label: "Failed" },
  { status: "rejected", label: "Rejected" },
];

const SOURCE_LABEL: Record<ContentQueueItem["source"], string> = {
  saved_keyword: "Saved keyword",
  search_console: "Search Console",
  ai_prompt: "AI prompt",
  manual: "Added by hand",
};

const REJECTABLE: ContentStatus[] = ["drafted", "in_cms_draft", "failed"];

export function ReviewQueue({
  projectId,
  canManage,
}: {
  projectId: string;
  canManage: boolean;
}) {
  const refresh = useRefreshAutopilot(projectId);
  const queueQuery = useQuery(contentQueueOptions(projectId));
  const [rejecting, setRejecting] = useState<ContentQueueItem | null>(null);

  const approveMutation = useMutation({
    mutationFn: (itemId: string) =>
      approveContentItem({ data: { projectId, itemId } }).then(unwrap),
    onSuccess: ({ scheduledFor }) =>
      toast.success("Approved", {
        description: `It goes live ${formatWhen(scheduledFor)}.`,
      }),
    onSettled: () => void refresh(),
  });

  const items = queueQuery.data;
  const waiting = items?.filter((item) => item.status === "in_cms_draft");

  let body;
  if (queueQuery.isPending) {
    body = <GhostRows rows={3} label="Loading the queue" />;
  } else if (!items) {
    body = (
      <LoadError
        error={queueQuery.error}
        fallback="Couldn't load the queue."
        onRetry={() => void queueQuery.refetch()}
        retrying={queueQuery.isFetching}
      />
    );
  } else if (items.length === 0) {
    body = (
      <SectionMessage icon={TrayIcon} title="Nothing in the queue yet" compact>
        Turn the autopilot on, or press Write one now. Drafts show up here.
      </SectionMessage>
    );
  } else {
    body = GROUPS.map(({ status, label }) => {
      const group = items.filter((item) => item.status === status);
      if (group.length === 0) return null;
      return (
        <div key={status} className="py-2">
          <h3 className="o-ws-faint pt-2 text-xs font-medium">
            {label} ({group.length})
          </h3>
          <ul className="divide-y divide-[var(--o-line)]">
            {group.map((item) => (
              <QueueItem
                key={item.id}
                item={item}
                canManage={canManage}
                approving={
                  approveMutation.isPending &&
                  approveMutation.variables === item.id
                }
                onApprove={() => approveMutation.mutate(item.id)}
                onReject={() => setRejecting(item)}
              />
            ))}
          </ul>
        </div>
      );
    });
  }

  return (
    <Section
      id="queue"
      title="Review queue"
      count={waiting?.length ? waiting.length : undefined}
      description={
        canManage
          ? "Read each draft in your CMS, then approve it to schedule it or reject it."
          : "Only owners and admins can approve or reject drafts."
      }
    >
      {body}
      {rejecting ? (
        <RejectDialog
          projectId={projectId}
          item={rejecting}
          onClose={() => setRejecting(null)}
        />
      ) : null}
    </Section>
  );
}

function QueueItem({
  item,
  canManage,
  approving,
  onApprove,
  onReject,
}: {
  item: ContentQueueItem;
  canManage: boolean;
  approving: boolean;
  onApprove: () => void;
  onReject: () => void;
}) {
  const editUrl = item.cmsEditUrl ? safeHttpUrl(item.cmsEditUrl) : null;
  const liveUrl =
    item.status === "published" && item.cmsUrl
      ? safeHttpUrl(item.cmsUrl)
      : null;
  const canApprove = canManage && item.status === "in_cms_draft";
  const canReject = canManage && REJECTABLE.includes(item.status);

  return (
    <li className="flex flex-col gap-2 py-4">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h4 className="min-w-0 text-[15px] font-medium break-words">
          {item.title || item.keyword}
        </h4>
        <span className="o-ws-faint text-xs tabular-nums">
          {usd(item.costUsd)}
        </span>
      </div>
      {item.reason ? <p className="o-ws-muted">{item.reason}</p> : null}
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="o-ws-tag">{SOURCE_LABEL[item.source]}</span>
        {item.title ? (
          <span className="o-ws-faint">Keyword: {item.keyword}</span>
        ) : null}
        {item.needsImage ? (
          <span className="o-ws-tag o-ws-tag-accent">
            Needs a featured image
          </span>
        ) : null}
        {item.scheduledFor && item.status !== "published" ? (
          <span className="o-ws-faint">
            Goes live {formatWhen(item.scheduledFor)}
          </span>
        ) : null}
        {item.publishedAt ? (
          <span className="o-ws-faint">
            Published {formatWhen(item.publishedAt)}
          </span>
        ) : null}
      </div>
      {item.failureReason && item.status === "failed" ? (
        <Note tone="bad">{item.failureReason}</Note>
      ) : null}
      {item.rejectionReason && item.status === "rejected" ? (
        <Note>Rejected: {item.rejectionReason}</Note>
      ) : null}
      <GateChecks checks={item.gateChecks} />
      <Sources sources={item.sources} />
      {canApprove || canReject || editUrl || liveUrl ? (
        <div className="flex flex-wrap gap-2 pt-1">
          {canApprove ? (
            <Btn
              size="sm"
              variant="primary"
              icon={<CheckIcon aria-hidden />}
              pending={approving}
              onClick={onApprove}
            >
              Approve
            </Btn>
          ) : null}
          {canReject ? (
            <Btn
              size="sm"
              variant="danger"
              icon={<XIcon aria-hidden />}
              disabled={approving}
              onClick={onReject}
            >
              Reject
            </Btn>
          ) : null}
          {editUrl ? (
            <a
              className={btnClass("secondary", "sm")}
              href={editUrl}
              target="_blank"
              rel="noreferrer"
            >
              <NotePencilIcon aria-hidden />
              Edit in CMS
            </a>
          ) : null}
          {liveUrl ? (
            <a
              className={btnClass("quiet", "sm")}
              href={liveUrl}
              target="_blank"
              rel="noreferrer"
            >
              <ArrowSquareOutIcon aria-hidden />
              View post
            </a>
          ) : null}
        </div>
      ) : null}
    </li>
  );
}

const CHECK_ICON = {
  pass: CheckCircleIcon,
  warn: WarningIcon,
  fail: XCircleIcon,
};

function GateChecks({ checks }: { checks: ContentQueueItem["gateChecks"] }) {
  if (checks.length === 0) return null;
  return (
    <ul className="flex flex-col gap-1" aria-label="Quality checks">
      {checks.map((check) => {
        const Icon = CHECK_ICON[check.status];
        return (
          <li
            key={check.id}
            className="o-ws-keystatus"
            data-tone={
              check.status === "pass"
                ? "ok"
                : check.status === "fail"
                  ? "bad"
                  : undefined
            }
            title={check.detail}
          >
            <Icon
              aria-label={check.status}
              className={
                check.status === "warn" ? "text-[var(--o-warn)]" : undefined
              }
            />
            <span>
              {check.label}
              {check.status !== "pass" && check.detail ? (
                <span className="o-ws-faint">: {check.detail}</span>
              ) : null}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

function Sources({ sources }: { sources: ContentQueueItem["sources"] }) {
  if (sources.length === 0) return null;
  return (
    <Collapsible>
      <CollapsibleTrigger className="o-ws-disclose text-xs">
        <CaretRightIcon aria-hidden />
        Research sources ({sources.length})
      </CollapsibleTrigger>
      <CollapsibleContent>
        <ul className="o-ws-disclosed flex flex-col gap-1 text-xs">
          {sources.map((source) => (
            <li key={source.url} className="flex min-w-0 items-center gap-2">
              <span className="o-ws-tag">
                {source.kind === "ai_cited" ? "Cited by AI" : "Search result"}
              </span>
              <SafeExternalLink
                url={source.url}
                label={source.title || source.url}
                className="o-ws-ext min-w-0 truncate"
              />
            </li>
          ))}
        </ul>
      </CollapsibleContent>
    </Collapsible>
  );
}
