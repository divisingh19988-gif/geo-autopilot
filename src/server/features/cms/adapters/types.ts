export type CmsProvider = "wordpress" | "ghost" | "webflow";

export type CmsCredentials =
  | { provider: "wordpress"; username: string; applicationPassword: string }
  // "id:secret", where the secret is hex.
  | { provider: "ghost"; adminApiKey: string }
  | { provider: "webflow"; apiToken: string };

export interface CmsConnectionConfig {
  /** Site origin for WordPress and Ghost; ignored for Webflow (always https://api.webflow.com/v2). */
  baseUrl: string;
  credentials: CmsCredentials;
  /** Webflow only. */
  siteId?: string | null;
  /** Webflow only, and required there. */
  collectionId?: string | null;
  defaultAuthor?: string | null;
  /** WordPress category id as a string, optional. */
  defaultCategory?: string | null;
}

export interface CmsCapabilities {
  /** Can the post carry JSON-LD. */
  supportsSchema: boolean;
  /** Can we set the SEO meta description. */
  supportsMeta: boolean;
  supportsTables: boolean;
  /** The CMS can publish at a future time on its own. */
  nativeScheduling: boolean;
  /** Who we are connected as, e.g. "admin (Administrator)". */
  accountLabel: string;
  /** Plain-English readout lines for the site owner. */
  notes: string[];
}

export interface CmsDraft {
  title: string;
  /** Article body, no <script>. */
  html: string;
  metaDescription?: string | null;
  /** JSON-LD text; the adapter decides where it goes, and drops it if unsupported. */
  jsonLd?: string | null;
  slug?: string | null;
}

export interface CmsPostRef {
  postId: string;
  url: string | null;
  editUrl: string | null;
}

export type CmsPostStatus = "draft" | "scheduled" | "published" | "missing";

export interface CmsAdapter {
  verify(): Promise<CmsCapabilities>;
  createDraft(draft: CmsDraft): Promise<CmsPostRef>;
  updateDraft(postId: string, draft: CmsDraft): Promise<CmsPostRef>;
  /** Native scheduling only. Changes ONLY status and publish date, never content. */
  schedule(postId: string, publishAt: Date): Promise<void>;
  /** Publish now. Changes ONLY status, never content. */
  publish(postId: string): Promise<void>;
  getStatus(
    postId: string,
  ): Promise<{ status: CmsPostStatus; url: string | null }>;
}

export class CmsError extends Error {
  constructor(
    message: string,
    public readonly details: { status?: number; retryable: boolean },
  ) {
    super(message);
    this.name = "CmsError";
  }
}
