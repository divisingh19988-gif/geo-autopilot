import { useId, useSyncExternalStore, type ReactNode } from "react";
import { useMutation } from "@tanstack/react-query";
import { revalidateLogic } from "@tanstack/react-form";
import { toast } from "sonner";
import { z } from "zod";
import { useAppForm } from "@/client/components/form/useAppForm";
import { Btn, Seg, Switch } from "@/client/components/optic";
import { Row, Section } from "@/client/features/settings/optic/layout";
import { getFieldError } from "@/client/lib/forms";
import { saveAutopilotSettings } from "@/serverFunctions/autopilot";
import { unwrap, useRefreshAutopilot, type AutopilotOverview } from "./queries";

function isTimeZone(value: string) {
  try {
    const format = new Intl.DateTimeFormat("en-US", { timeZone: value });
    return Boolean(format.resolvedOptions().timeZone);
  } catch {
    return false;
  }
}

const settingsSchema = z.object({
  postsPerWeek: z.number().int().min(1).max(7),
  publishHour: z
    .string()
    .refine(
      (value) => /^\d{1,2}$/.test(value.trim()) && Number(value) <= 23,
      "Enter an hour from 0 to 23.",
    ),
  timezone: z
    .string()
    .trim()
    .min(1, "Enter a timezone, like Europe/Berlin.")
    .refine(isTimeZone, "Unknown timezone. Use a name like Europe/Berlin."),
  monthlyBudgetUsd: z
    .string()
    .refine(
      (value) =>
        value.trim() !== "" &&
        Number.isFinite(Number(value)) &&
        Number(value) >= 0 &&
        Number(value) <= 10_000,
      "Enter an amount from 0 to 10,000.",
    ),
  authorName: z.string().max(120, "Keep it under 120 characters."),
  authorBio: z.string().max(600, "Keep it under 600 characters."),
  useSavedKeywords: z.boolean(),
  useSearchConsole: z.boolean(),
  useAiPrompts: z.boolean(),
});
type SettingsValues = z.infer<typeof settingsSchema>;

const POSTS_OPTIONS = [1, 2, 3, 4, 5, 6, 7].map((value) => ({
  value,
  label: String(value),
}));

const SOURCES = [
  {
    name: "useSavedKeywords",
    label: "Saved keywords",
    description: "Keywords you saved in this project.",
  },
  {
    name: "useSearchConsole",
    label: "Search Console",
    description: "Queries you already get impressions for but rank low on.",
  },
  {
    name: "useAiPrompts",
    label: "AI prompts",
    description: "Tracked prompts where AI answers don't mention you yet.",
  },
] as const;

// The server render has no browser, so the hint appears after hydration.
const noSubscribe = () => () => {};
const browserTimeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

/** How often and when to publish, the budget, the byline and topic sources. */
export function SettingsSection({
  projectId,
  overview,
}: {
  projectId: string;
  overview: AutopilotOverview;
}) {
  const refresh = useRefreshAutopilot(projectId);
  const ids = { hour: useId(), tz: useId(), budget: useId() };
  const authorId = useId();
  const bioId = useId();
  const localZone = useSyncExternalStore(
    noSubscribe,
    browserTimeZone,
    () => null,
  );
  const { settings, canManage } = overview;

  const saveMutation = useMutation({
    mutationFn: (values: SettingsValues) =>
      saveAutopilotSettings({
        data: {
          projectId,
          ...values,
          publishHour: Number(values.publishHour),
          monthlyBudgetUsd: Number(values.monthlyBudgetUsd),
          timezone: values.timezone.trim(),
          authorName: values.authorName.trim() || null,
          authorBio: values.authorBio.trim() || null,
        },
      }).then(unwrap),
    onSuccess: () => toast.success("Settings saved"),
    onSettled: () => void refresh(),
  });

  const form = useAppForm({
    defaultValues: {
      postsPerWeek: settings?.postsPerWeek ?? 2,
      publishHour: String(settings?.publishHour ?? 9),
      timezone: settings?.timezone ?? "UTC",
      monthlyBudgetUsd: String(settings?.monthlyBudgetUsd ?? 20),
      authorName: settings?.authorName ?? "",
      authorBio: settings?.authorBio ?? "",
      useSavedKeywords: settings?.useSavedKeywords ?? true,
      useSearchConsole: settings?.useSearchConsole ?? true,
      useAiPrompts: settings?.useAiPrompts ?? true,
    } satisfies SettingsValues,
    validationLogic: revalidateLogic(),
    validators: { onDynamic: settingsSchema },
    onSubmit: async ({ value, formApi }) => {
      await saveMutation.mutateAsync(value);
      if (formApi.state.values === value) formApi.reset(value);
    },
  });

  const disabled = !canManage;

  const textRow = (
    name: "publishHour" | "timezone" | "monthlyBudgetUsd",
    label: string,
    id: string,
    props: { hint?: ReactNode; description?: string; inputMode?: "numeric" },
  ) => (
    <form.Field name={name}>
      {(field) => {
        const error = getFieldError(field.state.meta.errors);
        return (
          <Row
            field
            label={label}
            htmlFor={id}
            description={props.description}
            hint={props.hint}
            error={error}
            hintId={`${id}-hint`}
          >
            <input
              id={id}
              className="o-input"
              name={field.name}
              value={field.state.value}
              inputMode={props.inputMode}
              disabled={disabled}
              onChange={(event) => field.handleChange(event.target.value)}
              onBlur={field.handleBlur}
              aria-invalid={error ? true : undefined}
              aria-describedby={error || props.hint ? `${id}-hint` : undefined}
            />
          </Row>
        );
      }}
    </form.Field>
  );

  return (
    <form.AppForm>
      <form.Form>
        <Section
          id="autopilot-settings"
          title="Settings"
          footer={
            canManage ? (
              <form.Subscribe
                selector={(state) => [state.isDefaultValue, state.isSubmitting]}
              >
                {([isDefaultValue, isSubmitting]) => (
                  <Btn
                    type="submit"
                    variant="primary"
                    disabled={isDefaultValue}
                    pending={isSubmitting}
                  >
                    Save settings
                  </Btn>
                )}
              </form.Subscribe>
            ) : (
              <p className="o-ws-foot-note">
                Only owners and admins can change these.
              </p>
            )
          }
        >
          <form.Field name="postsPerWeek">
            {(field) => (
              <Row
                label="Posts per week"
                description="Each one waits for your approval."
              >
                <Seg
                  label="Posts per week"
                  size="sm"
                  options={POSTS_OPTIONS.map((option) => ({
                    ...option,
                    disabled,
                  }))}
                  value={field.state.value}
                  onChange={field.handleChange}
                />
              </Row>
            )}
          </form.Field>
          {textRow("publishHour", "Publish hour", ids.hour, {
            description: "Approved posts go live at this hour.",
            hint: "0 to 23, in the timezone below.",
            inputMode: "numeric",
          })}
          <form.Subscribe selector={(state) => state.values.timezone}>
            {(timezone) =>
              textRow("timezone", "Timezone", ids.tz, {
                hint:
                  localZone && localZone !== timezone.trim() ? (
                    <>
                      Your browser uses {localZone}.{" "}
                      {disabled ? null : (
                        <button
                          type="button"
                          className="o-ws-link o-ws-text-btn"
                          onClick={() =>
                            form.setFieldValue("timezone", localZone)
                          }
                        >
                          Use it
                        </button>
                      )}
                    </>
                  ) : (
                    "A name like Europe/Berlin."
                  ),
              })
            }
          </form.Subscribe>
          {textRow("monthlyBudgetUsd", "Monthly budget (USD)", ids.budget, {
            description:
              "Model spend for research and writing. The autopilot stops for the month when it runs out.",
            inputMode: "numeric",
          })}
          <form.Field name="authorName">
            {(field) => (
              <Row
                field
                label="Author name"
                htmlFor={authorId}
                description="A real person, shown in the byline."
              >
                <input
                  id={authorId}
                  className="o-input"
                  name={field.name}
                  value={field.state.value}
                  maxLength={120}
                  disabled={disabled}
                  onChange={(event) => field.handleChange(event.target.value)}
                  onBlur={field.handleBlur}
                />
              </Row>
            )}
          </form.Field>
          <form.Field name="authorBio">
            {(field) => {
              const error = getFieldError(field.state.meta.errors);
              return (
                <Row
                  field
                  label="Author bio"
                  htmlFor={bioId}
                  description="Two or three sentences on why they know the topic."
                  error={error}
                  hintId={`${bioId}-hint`}
                >
                  <textarea
                    id={bioId}
                    data-slot="textarea"
                    name={field.name}
                    rows={3}
                    maxLength={600}
                    value={field.state.value}
                    disabled={disabled}
                    onChange={(event) => field.handleChange(event.target.value)}
                    onBlur={field.handleBlur}
                    aria-invalid={error ? true : undefined}
                  />
                </Row>
              );
            }}
          </form.Field>
          {SOURCES.map((source) => (
            <form.Field key={source.name} name={source.name}>
              {(field) => (
                <Row
                  label={`Topics from ${source.label}`}
                  description={source.description}
                >
                  <Switch
                    checked={field.state.value}
                    disabled={disabled}
                    onCheckedChange={field.handleChange}
                    aria-label={`Use ${source.label}`}
                  />
                </Row>
              )}
            </form.Field>
          ))}
        </Section>
      </form.Form>
    </form.AppForm>
  );
}
