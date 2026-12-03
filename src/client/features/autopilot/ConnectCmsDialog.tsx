import { useMutation } from "@tanstack/react-query";
import { revalidateLogic } from "@tanstack/react-form";
import { toast } from "sonner";
import { z } from "zod";
import { useAppForm } from "@/client/components/form/useAppForm";
import { Btn, GlassDialog, Seg } from "@/client/components/optic";
import { getStandardErrorMessage } from "@/client/lib/error-messages";
import { connectCms } from "@/serverFunctions/autopilot";
import { unwrap, useRefreshAutopilot } from "./queries";

type Provider = "wordpress" | "ghost" | "webflow";

export const PROVIDER_LABEL: Record<Provider, string> = {
  wordpress: "WordPress",
  ghost: "Ghost",
  webflow: "Webflow",
};

const HELP: Record<Provider, string> = {
  wordpress:
    "In WordPress, go to Users, then Profile, then Application Passwords. Give it a name, create it and paste it here.",
  ghost:
    "In Ghost, go to Settings, then Integrations, and add a custom integration. Copy its Admin API key.",
  webflow:
    "In Webflow, open Site settings, then Apps and integrations, and generate an API access token with CMS access. Copy the site id from the same place, and the collection id from your blog collection's settings.",
};

const REQUIRED: Record<Provider, (keyof Values)[]> = {
  wordpress: ["baseUrl", "username", "applicationPassword"],
  ghost: ["baseUrl", "adminApiKey"],
  webflow: ["apiToken", "siteId", "collectionId"],
};

const valuesSchema = z
  .object({
    provider: z.enum(["wordpress", "ghost", "webflow"]),
    baseUrl: z.string(),
    username: z.string(),
    applicationPassword: z.string(),
    defaultCategory: z.string(),
    adminApiKey: z.string(),
    apiToken: z.string(),
    siteId: z.string(),
    collectionId: z.string(),
  })
  .superRefine((values, ctx) => {
    for (const key of REQUIRED[values.provider]) {
      if (!values[key].trim())
        ctx.addIssue({ code: "custom", path: [key], message: "Required." });
    }
    if (
      values.provider === "ghost" &&
      values.adminApiKey.trim() &&
      !/^[a-f0-9]+:[a-f0-9]+$/i.test(values.adminApiKey.trim())
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["adminApiKey"],
        message: "Use the Admin API key, in the form id:secret.",
      });
    }
  });
type Values = z.infer<typeof valuesSchema>;

const EMPTY: Values = {
  provider: "wordpress",
  baseUrl: "",
  username: "",
  applicationPassword: "",
  defaultCategory: "",
  adminApiKey: "",
  apiToken: "",
  siteId: "",
  collectionId: "",
};

const PROVIDERS: Provider[] = ["wordpress", "ghost", "webflow"];

function toConnection(values: Values) {
  switch (values.provider) {
    case "wordpress":
      return {
        provider: "wordpress" as const,
        baseUrl: values.baseUrl.trim(),
        username: values.username.trim(),
        applicationPassword: values.applicationPassword.trim(),
        defaultCategory: values.defaultCategory.trim() || undefined,
      };
    case "ghost":
      return {
        provider: "ghost" as const,
        baseUrl: values.baseUrl.trim(),
        adminApiKey: values.adminApiKey.trim(),
      };
    case "webflow":
      return {
        provider: "webflow" as const,
        apiToken: values.apiToken.trim(),
        siteId: values.siteId.trim(),
        collectionId: values.collectionId.trim(),
      };
  }
}

/** Connects a CMS. The server checks the credentials before saving them. */
export function ConnectCmsDialog({
  projectId,
  onClose,
}: {
  projectId: string;
  onClose: () => void;
}) {
  const refresh = useRefreshAutopilot(projectId);
  const connectMutation = useMutation({
    mutationFn: (values: Values) =>
      connectCms({
        data: { projectId, connection: toConnection(values) },
      }).then(unwrap),
    onSuccess: () => {
      toast.success("CMS connected");
      onClose();
    },
    onError: (error) =>
      toast.error("Couldn't connect", {
        description: `${getStandardErrorMessage(error)} Check the address and the credentials.`,
      }),
    onSettled: () => void refresh(),
  });

  const form = useAppForm({
    defaultValues: EMPTY,
    validationLogic: revalidateLogic(),
    validators: { onDynamic: valuesSchema },
    onSubmit: async ({ value }) => {
      await connectMutation.mutateAsync(value);
    },
  });

  return (
    <GlassDialog
      title="Connect a CMS"
      description="Your credentials are encrypted and never shown again."
      onClose={onClose}
      busy={connectMutation.isPending}
    >
      <form.AppForm>
        <form.Form>
          <div className="o-ws-fields">
            <form.Field name="provider">
              {(field) => (
                <Seg
                  label="CMS"
                  block
                  options={PROVIDERS.map((value) => ({
                    value,
                    label: PROVIDER_LABEL[value],
                  }))}
                  value={field.state.value}
                  onChange={field.handleChange}
                />
              )}
            </form.Field>
            <form.Subscribe selector={(state) => state.values.provider}>
              {(provider) => (
                <>
                  <p className="o-ws-faint text-xs">{HELP[provider]}</p>
                  {provider === "webflow" ? null : (
                    <form.AppField name="baseUrl">
                      {(field) => (
                        <field.TextField
                          label="Site address"
                          placeholder="https://example.com"
                          autoComplete="off"
                        />
                      )}
                    </form.AppField>
                  )}
                  {provider === "wordpress" ? (
                    <>
                      <form.AppField name="username">
                        {(field) => (
                          <field.TextField
                            label="Username"
                            autoComplete="off"
                          />
                        )}
                      </form.AppField>
                      <form.AppField name="applicationPassword">
                        {(field) => (
                          <field.TextField
                            label="Application password"
                            type="password"
                            autoComplete="new-password"
                          />
                        )}
                      </form.AppField>
                      <form.AppField name="defaultCategory">
                        {(field) => (
                          <field.TextField
                            label="Category (optional)"
                            description="The category new posts go in."
                            autoComplete="off"
                          />
                        )}
                      </form.AppField>
                    </>
                  ) : null}
                  {provider === "ghost" ? (
                    <form.AppField name="adminApiKey">
                      {(field) => (
                        <field.TextField
                          label="Admin API key"
                          type="password"
                          autoComplete="new-password"
                        />
                      )}
                    </form.AppField>
                  ) : null}
                  {provider === "webflow" ? (
                    <>
                      <form.AppField name="apiToken">
                        {(field) => (
                          <field.TextField
                            label="API access token"
                            type="password"
                            autoComplete="new-password"
                          />
                        )}
                      </form.AppField>
                      <form.AppField name="siteId">
                        {(field) => (
                          <field.TextField label="Site id" autoComplete="off" />
                        )}
                      </form.AppField>
                      <form.AppField name="collectionId">
                        {(field) => (
                          <field.TextField
                            label="Blog collection id"
                            autoComplete="off"
                          />
                        )}
                      </form.AppField>
                    </>
                  ) : null}
                </>
              )}
            </form.Subscribe>
          </div>
          <div className="o-dialog-actions">
            <Btn variant="quiet" onClick={onClose}>
              Cancel
            </Btn>
            <form.Subscribe selector={(state) => state.isSubmitting}>
              {(isSubmitting) => (
                <Btn type="submit" variant="primary" pending={isSubmitting}>
                  Check and connect
                </Btn>
              )}
            </form.Subscribe>
          </div>
        </form.Form>
      </form.AppForm>
    </GlassDialog>
  );
}
