import { useMutation } from "@tanstack/react-query";
import { revalidateLogic } from "@tanstack/react-form";
import { toast } from "sonner";
import { z } from "zod";
import { useAppForm } from "@/client/components/form/useAppForm";
import { Btn, GlassDialog } from "@/client/components/optic";
import { rejectContentItem } from "@/serverFunctions/autopilot";
import { unwrap, useRefreshAutopilot, type ContentQueueItem } from "./queries";

const rejectSchema = z.object({
  reason: z
    .string()
    .trim()
    .min(1, "Say briefly what was wrong.")
    .max(500, "Keep it under 500 characters."),
});

/** Asks why before rejecting, so the reason stays with the draft. */
export function RejectDialog({
  projectId,
  item,
  onClose,
}: {
  projectId: string;
  item: ContentQueueItem;
  onClose: () => void;
}) {
  const refresh = useRefreshAutopilot(projectId);
  const rejectMutation = useMutation({
    mutationFn: (reason: string) =>
      rejectContentItem({
        data: { projectId, itemId: item.id, reason },
      }).then(unwrap),
    onSuccess: () => {
      toast.success("Draft rejected", {
        description: "It stays in your CMS as a draft, for reference.",
      });
      onClose();
    },
    onSettled: () => void refresh(),
  });

  const form = useAppForm({
    defaultValues: { reason: "" },
    validationLogic: revalidateLogic(),
    validators: { onDynamic: rejectSchema },
    onSubmit: async ({ value }) => {
      await rejectMutation.mutateAsync(value.reason.trim());
    },
  });

  return (
    <GlassDialog
      title="Reject this draft?"
      description={item.title || item.keyword}
      onClose={onClose}
      busy={rejectMutation.isPending}
      size="sm"
    >
      <form.AppForm>
        <form.Form>
          <form.AppField name="reason">
            {(field) => (
              <field.TextareaField
                label="Why?"
                description="A short note. It stays with the draft."
                rows={3}
                maxLength={500}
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
                <Btn type="submit" variant="destroy" pending={isSubmitting}>
                  Reject draft
                </Btn>
              )}
            </form.Subscribe>
          </div>
        </form.Form>
      </form.AppForm>
    </GlassDialog>
  );
}
