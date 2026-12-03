import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import {
  ArrowClockwiseIcon,
  CheckCircleIcon,
  PlugsConnectedIcon,
  XCircleIcon,
} from "@phosphor-icons/react";
import { toast } from "sonner";
import { Btn, ConfirmAction } from "@/client/components/optic";
import { Note, Row, Section } from "@/client/features/settings/optic/layout";
import { disconnectCms, reverifyCms } from "@/serverFunctions/autopilot";
import { ConnectCmsDialog, PROVIDER_LABEL } from "./ConnectCmsDialog";
import {
  timeAgo,
  useRefreshAutopilot,
  type AutopilotOverview,
} from "./queries";

function YesNo({ value }: { value: boolean }) {
  return (
    <span className="o-ws-keystatus" data-tone={value ? "ok" : "bad"}>
      {value ? <CheckCircleIcon aria-hidden /> : <XCircleIcon aria-hidden />}
      {value ? "Yes" : "No"}
    </span>
  );
}

/** Where drafts go, and what that CMS can take. */
export function CmsSection({
  projectId,
  overview,
}: {
  projectId: string;
  overview: AutopilotOverview;
}) {
  const refresh = useRefreshAutopilot(projectId);
  const [connecting, setConnecting] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const { cms, canManage } = overview;

  const reverifyMutation = useMutation({
    mutationFn: () => reverifyCms({ data: { projectId } }),
    onSuccess: (result) => {
      if (result.ok) toast.success("The CMS connection works");
      else
        toast.error("The CMS didn't accept the connection", {
          description: result.error,
        });
    },
    onSettled: () => void refresh(),
  });

  const disconnectMutation = useMutation({
    mutationFn: () => disconnectCms({ data: { projectId } }),
    onSuccess: () => {
      toast.success("CMS disconnected");
      setConfirming(false);
    },
    onSettled: () => void refresh(),
  });

  return (
    <Section
      id="cms"
      title="CMS"
      description="Drafts are saved here as unpublished posts. Approving one schedules it there."
      actions={
        canManage && cms ? (
          <>
            <Btn
              size="sm"
              variant="quiet"
              icon={<ArrowClockwiseIcon aria-hidden />}
              pending={reverifyMutation.isPending}
              onClick={() => reverifyMutation.mutate()}
            >
              Check again
            </Btn>
            <Btn size="sm" onClick={() => setConnecting(true)}>
              Change
            </Btn>
            <Btn size="sm" variant="danger" onClick={() => setConfirming(true)}>
              Disconnect
            </Btn>
          </>
        ) : null
      }
    >
      {!cms ? (
        <Row
          label="No CMS connected"
          description={
            canManage
              ? "Connect WordPress, Ghost or Webflow."
              : "An owner or admin can connect WordPress, Ghost or Webflow."
          }
        >
          {canManage ? (
            <Btn
              size="sm"
              variant="primary"
              icon={<PlugsConnectedIcon aria-hidden />}
              onClick={() => setConnecting(true)}
            >
              Connect a CMS
            </Btn>
          ) : null}
        </Row>
      ) : (
        <>
          {cms.lastVerifyError ? (
            <Note tone="bad">The last check failed: {cms.lastVerifyError}</Note>
          ) : null}
          <Row label={PROVIDER_LABEL[cms.provider]}>
            <span className="o-ws-muted o-ws-mono break-all">
              {cms.baseUrl}
            </span>
          </Row>
          <Row
            label="Schema markup"
            description="JSON-LD for the article and its FAQ."
          >
            <YesNo value={cms.supportsSchema} />
          </Row>
          <Row label="SEO meta description">
            <YesNo value={cms.supportsMeta} />
          </Row>
          <Row label="Tables">
            <YesNo value={cms.supportsTables} />
          </Row>
          <Row label="Last checked">
            <span className="o-ws-muted">
              {cms.lastVerifiedAt ? timeAgo(cms.lastVerifiedAt) : "Never"}
            </span>
          </Row>
        </>
      )}
      {connecting ? (
        <ConnectCmsDialog
          projectId={projectId}
          onClose={() => setConnecting(false)}
        />
      ) : null}
      {confirming ? (
        <ConfirmAction
          title="Disconnect the CMS?"
          confirmLabel="Disconnect"
          pending={disconnectMutation.isPending}
          onClose={() => setConfirming(false)}
          onConfirm={() => disconnectMutation.mutate()}
        >
          The autopilot can&rsquo;t write or schedule posts until you connect
          one again. Posts already in your CMS stay there.
        </ConfirmAction>
      ) : null}
    </Section>
  );
}
