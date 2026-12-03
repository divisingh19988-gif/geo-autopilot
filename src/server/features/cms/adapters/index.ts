import { createGhostAdapter } from "./ghost";
import type { CmsAdapter, CmsConnectionConfig } from "./types";
import { createWebflowAdapter } from "./webflow";
import { createWordPressAdapter } from "./wordpress";

/** The adapter for a connection. `fetchImpl` must screen private addresses
 *  and handle redirects; adapters never call the global fetch. */
export function createCmsAdapter(
  config: CmsConnectionConfig,
  fetchImpl: typeof fetch,
): CmsAdapter {
  const { credentials } = config;
  switch (credentials.provider) {
    case "wordpress":
      return createWordPressAdapter(config, credentials, fetchImpl);
    case "ghost":
      return createGhostAdapter(config, credentials, fetchImpl);
    case "webflow":
      return createWebflowAdapter(config, credentials, fetchImpl);
  }
}
