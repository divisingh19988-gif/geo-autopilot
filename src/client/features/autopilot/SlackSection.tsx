import { useId, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { revalidateLogic } from "@tanstack/react-form";
import { SlackLogoIcon } from "@phosphor-icons/react";
import { toast } from "sonner";
import { z } from "zod";
import { useAppForm } from "@/client/components/form/useAppForm";
import {
  Btn,
  ConfirmAction,
  GlassDialog,
  Switch,
} from "@/client/components/optic";
import { Note, Row, Section } from "@/client/features/settings/optic/layout";
import { getStandardErrorMessage } from "@/client/lib/error-messages";
import { getFieldError } from "@/client/lib/forms";
import {
  removeSlackChannel,
  saveSlackChannel,
  updateAlertSettings,
} from "@/serverFunctions/autopilot";
import { unwrap, useRefreshAutopilot, type AutopilotOverview } from "./queries";

type Channel = NonNullable<AutopilotOverview["slack"]>;

const GROUPS = [
  {
    name: "notifyContent",
    label: "Content",
    description: "A draft is ready, or a post changed in the CMS.",
  },
  {
    name: "notifyHealth",
    label: "Health",
    description: "A run failed, the budget ran out or a balance is low.",
  },
  {
    name: "notifyRank",
    label: "Rankings",
    description: "A tracked keyword dropped or left the top 10.",
  },
  {
    name: "notifyAi",
    label: "AI answers",
    description: "AI answers started or stopped citing you, or a new rival.",
  },
  {
    name: "notifyBacklinks",
    label: "Backlinks",
    description: "New and lost referring domains.",
  },
  {
    name: "notifyAudit",
    label: "Site audit",
    description: "New critical issues in a scheduled audit.",
  },
  {
    name: "weeklyDigest",
    label: "Weekly digest",
    description: "A short summary of the week, once a week.",
  },
] as const;

/** Slack alerts: the webhook, which groups to send, and a daily cap. */
export function SlackSection({
  projectId,
  overview,
}: {
  projectId: string;
  overview: AutopilotOverview;
}) {
  const refresh = useRefreshAutopilot(projectId);
  const [editing, setEditing] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const { slack, canManage } = overview;

  const removeMutation = useMutation({
    mutationFn: () => removeSlackChannel({ data: { projectId } }),
    onSuccess: () => {
      toast.success("Slack disconnected");
      setConfirming(false);
    },
    onSettled: () => void refresh(),
  });

  return (
    <Section
      id="slack"
      title="Slack alerts"
      description="Hear about new drafts, failures and changes in your rankings without opening the app."
      actions={
        canManage && slack ? (
          <>
            <Btn size="sm" onClick={() => setEditing(true)}>
              Change webhook
            </Btn>
            <Btn size="sm" variant="danger" onClick={() => setConfirming(true)}>
              Disconnect
            </Btn>
          </>
        ) : null
      }
    >
      {!slack ? (
        <Row
          label="Not connected"
          description={
            canManage
              ? "Paste a Slack incoming webhook URL. We send a test message to check it."
              : "An owner or admin can connect Slack."
          }
        >
          {canManage ? (
            <Btn
              size="sm"
              icon={<SlackLogoIcon aria-hidden />}
              onClick={() => setEditing(true)}
            >
              Connect Slack
            </Btn>
          ) : null}
        </Row>
      ) : (
        <>
          {slack.disabledReason ? (
            <Note tone="warn">
              Slack stopped accepting alerts: {slack.disabledReason}. Paste a
              new webhook URL to start again.
            </Note>
          ) : null}
          <Row label="Webhook" description="Saved and encrypted.">
            <span className="o-ws-muted o-ws-mono">
              https://hooks.slack.com/services/••••••••
            </span>
          </Row>
          <AlertSettingsForm
            key={slack.updatedAt}
            projectId={projectId}
            channel={slack}
            canManage={canManage}
          />
        </>
      )}
      {editing ? (
        <WebhookDialog
          projectId={projectId}
          onClose={() => setEditing(false)}
        />
      ) : null}
      {confirming ? (
        <ConfirmAction
          title="Disconnect Slack?"
          confirmLabel="Disconnect"
          pending={removeMutation.isPending}
          onClose={() => setConfirming(false)}
          onConfirm={() => removeMutation.mutate()}
        >
          Alerts still show up on this page, but nothing is sent to Slack.
        </ConfirmAction>
      ) : null}
    </Section>
  );
}

const alertSchema = z.object({
  enabled: z.boolean(),
  notifyContent: z.boolean(),
  notifyHealth: z.boolean(),
  notifyRank: z.boolean(),
  notifyAi: z.boolean(),
  notifyBacklinks: z.boolean(),
  notifyAudit: z.boolean(),
  weeklyDigest: z.boolean(),
  dailyCap: z
    .string()
    .refine(
      (value) =>
        /^\d{1,3}$/.test(value.trim()) &&
        Number(value) >= 1 &&
        Number(value) <= 200,
      "Enter a number from 1 to 200.",
    ),
});
type AlertValues = z.infer<typeof alertSchema>;

function AlertSettingsForm({
  projectId,
  channel,
  canManage,
}: {
  projectId: string;
  channel: Channel;
  canManage: boolean;
}) {
  const refresh = useRefreshAutopilot(projectId);
  const capId = useId();
  const saveMutation = useMutation({
    mutationFn: (values: AlertValues) =>
      updateAlertSettings({
        data: { projectId, ...values, dailyCap: Number(values.dailyCap) },
      }),
    onSuccess: () => toast.success("Alert settings saved"),
    onSettled: () => void refresh(),
  });

  const form = useAppForm({
    defaultValues: {
      enabled: channel.enabled,
      notifyContent: channel.notifyContent,
      notifyHealth: channel.notifyHealth,
      notifyRank: channel.notifyRank,
      notifyAi: channel.notifyAi,
      notifyBacklinks: channel.notifyBacklinks,
      notifyAudit: channel.notifyAudit,
      weeklyDigest: channel.weeklyDigest,
      dailyCap: String(channel.dailyCap),
    } satisfies AlertValues,
    validationLogic: revalidateLogic(),
    validators: { onDynamic: alertSchema },
    onSubmit: async ({ value, formApi }) => {
      await saveMutation.mutateAsync(value);
      if (formApi.state.values === value) formApi.reset(value);
    },
  });

  const disabled = !canManage;
  return (
    <form.AppForm>
      <form.Form>
        <form.Field name="enabled">
          {(field) => (
            <Row
              label="Send alerts to Slack"
              description="Turn off to keep the webhook but stop sending."
            >
              <Switch
                checked={field.state.value}
                disabled={disabled}
                onCheckedChange={field.handleChange}
                aria-label="Send alerts to Slack"
              />
            </Row>
          )}
        </form.Field>
        {GROUPS.map((group) => (
          <form.Field key={group.name} name={group.name}>
            {(field) => (
              <Row label={group.label} description={group.description}>
                <Switch
                  checked={field.state.value}
                  disabled={disabled}
                  onCheckedChange={field.handleChange}
                  aria-label={group.label}
                />
              </Row>
            )}
          </form.Field>
        ))}
        <form.Field name="dailyCap">
          {(field) => {
            const error = getFieldError(field.state.meta.errors);
            return (
              <Row
                field
                label="Daily cap"
                htmlFor={capId}
                description="The most alerts sent to Slack in one day. The rest still show below."
                error={error}
                hintId={`${capId}-hint`}
              >
                <input
                  id={capId}
                  className="o-input"
                  name={field.name}
                  inputMode="numeric"
                  value={field.state.value}
                  disabled={disabled}
                  onChange={(event) => field.handleChange(event.target.value)}
                  onBlur={field.handleBlur}
                  aria-invalid={error ? true : undefined}
                  aria-describedby={error ? `${capId}-hint` : undefined}
                />
              </Row>
            );
          }}
        </form.Field>
        {canManage ? (
          <div className="flex justify-end pt-3">
            <form.Subscribe
              selector={(state) => [state.isDefaultValue, state.isSubmitting]}
            >
              {([isDefaultValue, isSubmitting]) => (
                <Btn
                  type="submit"
                  variant="primary"
                  size="sm"
                  disabled={isDefaultValue}
                  pending={isSubmitting}
                >
                  Save alert settings
                </Btn>
              )}
            </form.Subscribe>
          </div>
        ) : null}
      </form.Form>
    </form.AppForm>
  );
}

const webhookSchema = z.object({
  webhookUrl: z
    .string()
    .trim()
    .startsWith(
      "https://hooks.slack.com/",
      "Use a Slack incoming webhook URL. It starts with https://hooks.slack.com/.",
    ),
});

function WebhookDialog({
  projectId,
  onClose,
}: {
  projectId: string;
  onClose: () => void;
}) {
  const refresh = useRefreshAutopilot(projectId);
  const saveMutation = useMutation({
    mutationFn: (webhookUrl: string) =>
      saveSlackChannel({ data: { projectId, webhookUrl } }).then(unwrap),
    onSuccess: () => {
      toast.success("Slack connected", {
        description: "We sent a test message to the channel.",
      });
      onClose();
    },
    onError: (error) =>
      toast.error("Slack didn't accept the test message", {
        description: `${getStandardErrorMessage(error)} Check the webhook URL.`,
      }),
    onSettled: () => void refresh(),
  });

  const form = useAppForm({
    defaultValues: { webhookUrl: "" },
    validationLogic: revalidateLogic(),
    validators: { onDynamic: webhookSchema },
    onSubmit: async ({ value }) => {
      await saveMutation.mutateAsync(value.webhookUrl.trim());
    },
  });

  return (
    <GlassDialog
      title="Connect Slack"
      description="In Slack, create an app, turn on Incoming Webhooks, add a webhook to a channel and copy its URL."
      onClose={onClose}
      busy={saveMutation.isPending}
      size="sm"
    >
      <form.AppForm>
        <form.Form>
          <form.AppField name="webhookUrl">
            {(field) => (
              <field.TextField
                label="Webhook URL"
                type="password"
                autoComplete="off"
                placeholder="https://hooks.slack.com/services/..."
                autoFocus
              />
            )}
          </form.AppField>
          <div className="o-dialog-actions">
            <Btn variant="quiet" onClick={onClose}>
              Cancel
            </Btn>
            <form.Subscribe selector={(state) => state.isSubmitting}>
              {(isSubmitting) => (
                <Btn type="submit" variant="primary" pending={isSubmitting}>
                  Send test and save
                </Btn>
              )}
            </form.Subscribe>
          </div>
        </form.Form>
      </form.AppForm>
    </GlassDialog>
  );
}
