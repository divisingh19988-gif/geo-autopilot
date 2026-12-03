import { useQuery } from "@tanstack/react-query";
import {
  GhostRows,
  LoadError,
  Section,
  WorkspacePage,
} from "@/client/features/settings/optic/layout";
import { CmsSection } from "./CmsSection";
import { autopilotOverviewOptions } from "./queries";
import { RecentAlerts } from "./RecentAlerts";
import { ReviewQueue } from "./ReviewQueue";
import { SchedulesSection } from "./SchedulesSection";
import { SettingsSection } from "./SettingsSection";
import { SlackSection } from "./SlackSection";
import { ReadinessSection, StatusSection } from "./StatusSection";

export function AutopilotPage({ projectId }: { projectId: string }) {
  const overviewQuery = useQuery(autopilotOverviewOptions(projectId));
  const overview = overviewQuery.data;

  let body;
  if (overviewQuery.isPending) {
    body = (
      <Section title="Status">
        <GhostRows rows={4} label="Loading the autopilot" />
      </Section>
    );
  } else if (!overview) {
    body = (
      <Section title="Status">
        <LoadError
          error={overviewQuery.error}
          fallback="Couldn't load the autopilot."
          onRetry={() => void overviewQuery.refetch()}
          retrying={overviewQuery.isFetching}
        />
      </Section>
    );
  } else {
    body = (
      <>
        {overviewQuery.isError ? (
          <LoadError
            error={overviewQuery.error}
            fallback="Couldn't refresh the autopilot."
            onRetry={() => void overviewQuery.refetch()}
            retrying={overviewQuery.isFetching}
          />
        ) : null}
        <StatusSection projectId={projectId} overview={overview} />
        <ReadinessSection projectId={projectId} overview={overview} />
        <ReviewQueue projectId={projectId} canManage={overview.canManage} />
        <SettingsSection projectId={projectId} overview={overview} />
        <CmsSection projectId={projectId} overview={overview} />
        <SlackSection projectId={projectId} overview={overview} />
        <SchedulesSection
          projectId={projectId}
          canManage={overview.canManage}
        />
        <RecentAlerts events={overview.events} />
      </>
    );
  }

  return (
    <WorkspacePage
      title="Autopilot"
      description="Drafts blog posts for you on a schedule. You approve each one before it goes live."
    >
      {body}
    </WorkspacePage>
  );
}
