import { crawlDelaySeconds, isAllowed } from "./robots.ts";

export const USER_AGENT = "personal-rental-checker/1.0";
const ORIGIN = "https://suumo.jp";
const MIN_INTERVAL_MS = 10_000, JITTER_MS = 5_000, TIMEOUT_MS = 30_000, MAX_BYTES = 5 * 1024 * 1024, ATTEMPTS = 3;
const REFUSALS = new Set([401, 403, 407, 429, 451]);

// Messages are fixed codes only; response content and network details never reach logs.
class ReasonError extends Error {
  readonly reason: string;
  constructor(reason: string) { super(reason); this.name = new.target.name; this.reason = reason; }
}
/** Stop now and stay stopped until the user reviews it. */
export class HaltError extends ReasonError {}
/** Only this run failed. */
export class IncompleteError extends ReasonError {}

export function listUrl(page: number): string {
  if (!Number.isInteger(page) || page < 1 || page > 200) throw new RangeError("Invalid list page");
  // No layout filter: whether the 1LDK option includes 1SLDK is unverified and S types must not be lost.
  const query = new URLSearchParams({ ar: "030", bs: "040", ta: "13", sc: "13104", cb: "0.0", ct: "21.0", co: "1", et: "9999999",
    mb: "30", mt: "9999999", cn: "9999999", ts: "1", po1: "12", pc: "50", page: String(page) });
  return `${ORIGIN}/jj/chintai/ichiran/FR301FC001/?${query}`;
}

export interface PoliteClient { robots(): Promise<string>; listPage(page: number): Promise<string> }
interface Dependencies { fetch: typeof fetch; sleep: (ms: number) => Promise<void>; now: () => number; random: () => number }

async function readBody(response: Response): Promise<string> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  if (response.body) {
    for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
      size += chunk.byteLength;
      if (size > MAX_BYTES) throw new IncompleteError("BODY_TOO_LARGE");
      chunks.push(chunk);
    }
  }
  return new TextDecoder().decode(Buffer.concat(chunks));
}

export function createPoliteClient(deps: Dependencies): PoliteClient {
  let lastStart: number | null = null;
  let intervalMs = MIN_INTERVAL_MS;
  let robotsText: string | null = null;
  let halted: HaltError | null = null;
  let queue: Promise<unknown> = Promise.resolve();

  async function attempt(url: string, html: boolean): Promise<string> {
    if (lastStart !== null) {
      const wait = lastStart + intervalMs + deps.random() * JITTER_MS - deps.now();
      if (wait > 0) await deps.sleep(wait);
    }
    lastStart = deps.now();
    const response = await deps.fetch(url, { headers: { "User-Agent": USER_AGENT }, redirect: "manual", signal: AbortSignal.timeout(TIMEOUT_MS) });
    const { status } = response;
    if (status !== 200) {
      await response.body?.cancel();
      if (response.type === "opaqueredirect") throw new HaltError("REDIRECT");
      if ((status >= 300 && status < 400) || REFUSALS.has(status)) throw new HaltError(`HTTP_${status}`);
      if (status === 503 && response.headers.has("retry-after")) throw new HaltError("HTTP_503_RETRY_AFTER");
      if (status >= 500) throw new Error("retryable");
      throw new IncompleteError(`HTTP_${status}`);
    }
    if (html && !/^(?:text\/html|application\/xhtml\+xml)\b/i.test(response.headers.get("content-type") ?? "")) {
      await response.body?.cancel();
      throw new IncompleteError("CONTENT_TYPE");
    }
    return readBody(response);
  }

  async function request(url: string, html: boolean): Promise<string> {
    for (let tries = 1; ; tries += 1) {
      try {
        return await attempt(url, html);
      } catch (error) {
        if (error instanceof ReasonError) throw error;
        if (tries === ATTEMPTS) throw new IncompleteError("NETWORK");
      }
    }
  }

  // One request at a time, even for concurrent callers. A halt blocks everything queued behind it.
  function serialize<T>(work: () => Promise<T>): Promise<T> {
    const result = queue.then(async () => {
      if (halted) throw halted;
      try {
        return await work();
      } catch (error) {
        if (error instanceof HaltError) halted = error;
        throw error;
      }
    });
    queue = result.catch(() => undefined);
    return result;
  }

  function checkAllowed(text: string, url: string): void {
    const { pathname, search } = new URL(url);
    if (!isAllowed(text, USER_AGENT, pathname + search)) throw new HaltError("ROBOTS_DISALLOWED");
  }

  return {
    robots: () => serialize(async () => {
      const text = await request(`${ORIGIN}/robots.txt`, false);
      checkAllowed(text, listUrl(1));
      intervalMs = Math.max(MIN_INTERVAL_MS, (crawlDelaySeconds(text, USER_AGENT) ?? 0) * 1000);
      robotsText = text;
      return text;
    }),
    listPage: (page) => serialize(async () => {
      if (robotsText === null) throw new IncompleteError("ROBOTS_NOT_CHECKED");
      const url = listUrl(page);
      checkAllowed(robotsText, url);
      return request(url, true);
    }),
  };
}
