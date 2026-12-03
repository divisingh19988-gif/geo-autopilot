import { normalizeAndValidateStartUrl } from "@/server/lib/audit/url-policy";
import { AppError } from "@/server/lib/errors";
import { getOptionalEnvValue } from "@/server/lib/runtime-env";

// Fixed provider API: exempt from address screening, like DataForSEO.
const WEBFLOW_API_ORIGIN = "https://api.webflow.com";
const REQUEST_TIMEOUT_MS = 30_000;

function isTruthy(value: string | undefined) {
  return ["1", "true", "yes", "on"].includes(value?.trim().toLowerCase() ?? "");
}

function urlOf(input: RequestInfo | URL): string {
  if (typeof input === "string") return input;
  if (input instanceof URL) return input.href;
  return input.url;
}

/**
 * The fetch CMS adapters use. A CMS address comes from an owner or admin, so
 * every request re-checks it against private and internal addresses (DNS
 * included) unless CMS_ALLOW_PRIVATE_HOSTS opts in, for a CMS on a private
 * network you trust. Redirects are never followed: a REST API that redirects
 * means the saved address is wrong, and following it could leave the
 * screened host. The crawl gateway only relays reads, so writes go direct.
 */
export async function createCmsFetch(): Promise<typeof fetch> {
  const allowPrivate = isTruthy(
    await getOptionalEnvValue("CMS_ALLOW_PRIVATE_HOSTS"),
  );
  return async (input, init) => {
    const url = urlOf(input);
    if (!allowPrivate && new URL(url).origin !== WEBFLOW_API_ORIGIN) {
      await normalizeAndValidateStartUrl(url);
    }
    const response = await fetch(url, {
      ...init,
      redirect: "manual",
      signal: init?.signal ?? AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get("location") ?? "another address";
      throw new AppError(
        "VALIDATION_ERROR",
        `The CMS redirected to ${location}. Save that address as the site URL instead.`,
      );
    }
    return response;
  };
}
