// Copyright (c) 2027 onelpawarai. All rights reserved.

/**
 * Request event for the server toolkit.
 *
 * Wraps a `Request` with the ergonomics a handler needs: parsed query, route
 * params, typed JSON/form/text bodies, cookie read/write, and response helpers
 * that record the outcome on the event so middleware can observe it.
 */

export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly data?: unknown,
  ) {
    super(message);
    this.name = "HttpError";
  }
}

export interface EventContext {
  [key: string]: unknown;
}

export class H3Event<Body = unknown> {
  readonly request: Request;
  readonly url: URL;
  readonly context: EventContext;
  params: Record<string, string> = {};
  private bodyPromise: Promise<Body> | undefined;
  private response: Response | undefined;

  constructor(request: Request, context: EventContext = {}) {
    this.request = request;
    this.url = new URL(request.url);
    this.context = context;
  }

  get method(): string {
    return this.request.method.toUpperCase();
  }

  get headers(): Headers {
    return this.request.headers;
  }

  get query(): URLSearchParams {
    return this.url.searchParams;
  }

  getQuery(key: string): string | undefined {
    return this.url.searchParams.get(key) ?? undefined;
  }

  getHeader(name: string): string | undefined {
    return this.request.headers.get(name) ?? undefined;
  }

  /** Client address when the runtime exposes it (Bun/Node adapters). */
  get clientAddress(): string | undefined {
    const address = (this.request as Request & { ip?: string }).ip;
    return address ?? this.getHeader("x-forwarded-for")?.split(",")[0]?.trim();
  }

  async readText(): Promise<string> {
    return this.request.text();
  }

  /** Parses JSON, form bodies or returns raw text based on the content type. */
  async body(): Promise<Body> {
    this.bodyPromise ??= (async () => {
      const contentType = this.getHeader("content-type") ?? "";
      if (contentType.includes("application/json")) {
        const raw = await this.request.text();
        if (!raw) return {} as Body;
        try {
          return JSON.parse(raw) as Body;
        } catch (error) {
          throw new HttpError(400, "invalid JSON body", { cause: (error as Error).message });
        }
      }
      if (contentType.includes("application/x-www-form-urlencoded")) {
        return Object.fromEntries(new URLSearchParams(await this.request.text())) as Body;
      }
      if (contentType.includes("multipart/form-data")) {
        const form = await this.request.formData();
        return Object.fromEntries([...form.entries()].map(([key, value]) => [key, value])) as Body;
      }
      return (await this.request.text()) as Body;
    })();
    return this.bodyPromise;
  }

  cookies(): Record<string, string> {
    const header = this.getHeader("cookie");
    if (!header) return {};
    const cookies: Record<string, string> = {};
    for (const part of header.split(";")) {
      const index = part.indexOf("=");
      if (index === -1) continue;
      cookies[part.slice(0, index).trim()] = decodeURIComponent(part.slice(index + 1).trim());
    }
    return cookies;
  }

  getCookie(name: string): string | undefined {
    return this.cookies()[name];
  }

  /** Sets the response (last call wins) and returns it for direct use. */
  respond(response: Response): Response {
    this.response = response;
    return response;
  }

  get handled(): Response | undefined {
    return this.response;
  }

  json(data: unknown, init: ResponseInit = {}): Response {
    return this.respond(json(data, init));
  }

  text(value: string, init: ResponseInit = {}): Response {
    return this.respond(text(value, init));
  }

  html(value: string, init: ResponseInit = {}): Response {
    return this.respond(html(value, init));
  }

  redirect(location: string, status: 301 | 302 | 303 | 307 | 308 = 302): Response {
    return this.respond(redirect(location, status));
  }

  noContent(status = 204): Response {
    return this.respond(new Response(null, { status }));
  }

  setCookie(name: string, value: string, options: { maxAge?: number; path?: string; httpOnly?: boolean; secure?: boolean; sameSite?: "Strict" | "Lax" | "None" } = {}): void {
    const parts = [`${encodeURIComponent(name)}=${encodeURIComponent(value)}`];
    parts.push(`Path=${options.path ?? "/"}`);
    if (options.maxAge !== undefined) parts.push(`Max-Age=${options.maxAge}`);
    if (options.httpOnly) parts.push("HttpOnly");
    if (options.secure) parts.push("Secure");
    if (options.sameSite) parts.push(`SameSite=${options.sameSite}`);
    this.request.headers.append("x-zyraxon-set-cookie", parts.join("; "));
  }
}

export function json(data: unknown, init: ResponseInit = {}): Response {
  const headers = new Headers(init.headers);
  if (!headers.has("content-type")) headers.set("content-type", "application/json; charset=utf-8");
  return new Response(JSON.stringify(data), { ...init, headers });
}

export function text(value: string, init: ResponseInit = {}): Response {
  const headers = new Headers(init.headers);
  if (!headers.has("content-type")) headers.set("content-type", "text/plain; charset=utf-8");
  return new Response(value, { ...init, headers });
}

export function html(value: string, init: ResponseInit = {}): Response {
  const headers = new Headers(init.headers);
  if (!headers.has("content-type")) headers.set("content-type", "text/html; charset=utf-8");
  return new Response(value, { ...init, headers });
}

export function redirect(location: string, status: 301 | 302 | 303 | 307 | 308 = 302): Response {
  return new Response(null, { status, headers: { location } });
}

export function noContent(status = 204): Response {
  return new Response(null, { status });
}

/** Streams a generator/iterable of chunks as the response body. */
export function streamResponse(chunks: AsyncIterable<Uint8Array> | Iterable<Uint8Array>, init: ResponseInit = {}): Response {
  const iterator =
    (chunks as AsyncIterable<Uint8Array>)[Symbol.asyncIterator]?.() ??
    (chunks as Iterable<Uint8Array>)[Symbol.iterator]();
  return new Response(
    new ReadableStream<Uint8Array>({
      async pull(controller) {
        const next = await iterator.next();
        if (next.done) controller.close();
        else controller.enqueue(next.value);
      },
    }),
    init,
  );
}
