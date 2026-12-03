import { vi } from "vitest";

/** A fetch that answers each call with the next response, as JSON. */
export function mockFetch(
  ...responses: Array<{ status?: number; body?: unknown }>
) {
  const fetchMock = vi.fn<typeof fetch>();
  for (const { status = 200, body = {} } of responses) {
    fetchMock.mockResolvedValueOnce(Response.json(body, { status }));
  }
  return fetchMock;
}

/** The URL, method, headers and parsed JSON body of the nth call. */
export function sentRequest(
  fetchMock: ReturnType<typeof mockFetch>,
  index: number,
) {
  const [url, init] = fetchMock.mock.calls[index] ?? [];
  const body: unknown =
    typeof init?.body === "string" ? JSON.parse(init.body) : undefined;
  return {
    url: url instanceof Request ? url.url : url?.toString(),
    method: init?.method,
    headers: new Headers(init?.headers),
    body,
  };
}
