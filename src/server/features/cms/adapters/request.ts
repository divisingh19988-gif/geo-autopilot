import { z } from "zod";
import { CmsError } from "./types";

/** What to tell the site owner when the CMS answers 401, 403 or 404. */
export interface CmsErrorMessages {
  unauthorized: string;
  forbidden: string;
  notFound: string;
}

export interface CmsRequest<T> {
  /** "WordPress", "Ghost" or "Webflow", used in generic messages. */
  provider: string;
  fetchImpl: typeof fetch;
  url: string;
  method?: string;
  headers: Record<string, string>;
  body?: unknown;
  schema: z.ZodType<T>;
  messages: CmsErrorMessages;
}

// The error shapes the three CMSs use: WordPress { message }, Ghost
// { errors: [{ message, context }] }, Webflow { message, details }.
const providerErrorSchema = z.object({
  message: z.string().optional(),
  errors: z
    .array(z.object({ message: z.string(), context: z.string().nullish() }))
    .optional(),
  details: z.array(z.object({ description: z.string() })).optional(),
});

/** Sends one CMS API call and returns its validated JSON body. */
export async function cmsRequest<T>(request: CmsRequest<T>): Promise<T> {
  const { provider, url } = request;
  const headers: Record<string, string> = {
    Accept: "application/json",
    ...request.headers,
  };
  if (request.body !== undefined) headers["Content-Type"] = "application/json";

  let response: Response;
  try {
    response = await request.fetchImpl(url, {
      method: request.method ?? "GET",
      headers,
      body:
        request.body === undefined ? undefined : JSON.stringify(request.body),
    });
  } catch (error) {
    const reason = error instanceof Error ? ` (${error.message})` : "";
    throw new CmsError(
      `Couldn't reach ${provider} at ${new URL(url).host}${reason}. Check the site address and that the site is online.`,
      { retryable: true },
    );
  }

  const text = await response.text();
  if (!response.ok) {
    throw new CmsError(errorMessage(response.status, text, request), {
      status: response.status,
      retryable: response.status === 429 || response.status >= 500,
    });
  }

  const parsed = request.schema.safeParse(parseJson(text));
  if (!parsed.success) {
    throw new CmsError(
      `${provider} sent a response geo-autopilot couldn't read. Check that the address points at the ${provider} site itself.`,
      { status: response.status, retryable: false },
    );
  }
  return parsed.data;
}

/** True when the CMS answered that the post doesn't exist (404 or 410). */
export function isGone(error: unknown): boolean {
  const status = error instanceof CmsError ? error.details.status : undefined;
  return status === 404 || status === 410;
}

function errorMessage(
  status: number,
  text: string,
  { provider, messages }: CmsRequest<unknown>,
): string {
  if (status === 401) return messages.unauthorized;
  if (status === 403) return messages.forbidden;
  if (status === 404) return messages.notFound;
  if (status === 429) {
    return `${provider} is limiting how often geo-autopilot can call it. It will try again shortly.`;
  }
  if (status >= 500) {
    return `${provider} had a server error (HTTP ${status}). geo-autopilot will try again shortly.`;
  }
  const detail = providerDetail(text);
  return `${provider} rejected the request (HTTP ${status})${detail ? `: ${detail}` : "."}`;
}

function providerDetail(text: string): string | null {
  const parsed = providerErrorSchema.safeParse(parseJson(text));
  if (!parsed.success) return null;
  const { message, errors, details } = parsed.data;
  const ghostError = errors?.[0];
  const parts = ghostError
    ? [ghostError.message, ghostError.context]
    : [message, details?.[0]?.description];
  const detail = parts.filter(Boolean).join(" ").trim();
  return detail ? detail.slice(0, 300) : null;
}

function parseJson(text: string): unknown {
  if (!text) return undefined;
  try {
    const value: unknown = JSON.parse(text);
    return value;
  } catch {
    return undefined;
  }
}
