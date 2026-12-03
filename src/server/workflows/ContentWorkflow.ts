import {
  WorkflowEntrypoint,
  type WorkflowEvent,
  type WorkflowStep,
} from "cloudflare:workers";
import { pgStep } from "./pgStep";
import {
  briefItem,
  draftItem,
  failItem,
  pickTarget,
  pushItem,
  researchItem,
} from "@/server/features/content/services/contentPipeline";
import { ContentRepository } from "@/server/features/content/repositories/ContentRepository";

type ContentPayload = { projectId: string; organizationId: string };

// Model calls are billed, so those steps run once: a retry could pay twice.
const PAID_STEP = {
  retries: { limit: 0, delay: "1 second" as const },
  timeout: "10 minutes" as const,
};
// Picking (a few SERP lookups), reading pages and the CMS push are safe to
// repeat: the item and its CMS post id are saved before each step returns.
const FREE_STEP = {
  retries: { limit: 2, delay: "30 seconds" as const },
  timeout: "5 minutes" as const,
};

/**
 * One autopilot content run for a project: pick a topic, research it,
 * write a brief and a draft, run the quality gate (one rewrite with its
 * feedback), and put the draft in the CMS. Nothing is published here; an
 * owner or admin approves it first.
 */
export class ContentWorkflow extends WorkflowEntrypoint<Env, ContentPayload> {
  async run(event: WorkflowEvent<ContentPayload>, step: WorkflowStep) {
    const scope = event.payload;
    let itemId: string | null = null;
    try {
      const picked = await pgStep(step, "pick", FREE_STEP, () =>
        pickTarget(scope),
      );
      if ("skipped" in picked) {
        await pgStep(step, "record-skip", FREE_STEP, async () => {
          await ContentRepository.setSkipReason(
            scope.projectId,
            picked.skipped,
          );
          return null;
        });
        return { skipped: picked.skipped };
      }
      itemId = picked.itemId;
      const id = picked.itemId;

      const pages = await pgStep(step, "research", FREE_STEP, () =>
        researchItem(id),
      );
      const brief = await pgStep(step, "brief", PAID_STEP, () =>
        briefItem(id, pages),
      );
      let result = await pgStep(step, "draft-1", PAID_STEP, () =>
        draftItem(id, pages, brief, []),
      );
      if (!result.passed) {
        const feedback = result.feedback;
        result = await pgStep(step, "draft-2", PAID_STEP, () =>
          draftItem(id, pages, brief, feedback),
        );
      }
      if (!result.passed) {
        throw new Error(
          `The draft failed the quality gate twice: ${result.feedback.join(" ")}`,
        );
      }
      await pgStep(step, "push", FREE_STEP, async () => {
        await pushItem(id);
        return null;
      });
      return { itemId: id };
    } catch (error) {
      const failedItem = itemId;
      await pgStep(step, "record-failure", FREE_STEP, async () => {
        await failItem(scope, failedItem, error);
        return null;
      });
      return { failed: error instanceof Error ? error.message : String(error) };
    }
  }
}
