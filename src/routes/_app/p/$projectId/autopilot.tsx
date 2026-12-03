import { createFileRoute } from "@tanstack/react-router";
import { AutopilotPage } from "@/client/features/autopilot/AutopilotPage";
import {
  autopilotOverviewOptions,
  contentQueueOptions,
} from "@/client/features/autopilot/queries";
import { pageHead } from "@/client/lib/pageHead";
import { queryClient } from "@/client/tanstack-db/queryClient";

export const Route = createFileRoute("/_app/p/$projectId/autopilot")({
  head: () => pageHead("Autopilot"),
  loader: ({ params }) => {
    // Start both reads on link intent without holding up navigation.
    void queryClient.prefetchQuery(autopilotOverviewOptions(params.projectId));
    void queryClient.prefetchQuery(contentQueueOptions(params.projectId));
  },
  component: AutopilotRoute,
});

function AutopilotRoute() {
  const { projectId } = Route.useParams();
  // Keyed, so no open form or dialog carries over when the project switches.
  return <AutopilotPage key={projectId} projectId={projectId} />;
}
