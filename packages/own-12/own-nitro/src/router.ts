// Copyright (c) 2027 onelpawarai. All rights reserved.

/**
 * Router, app and hooks.
 *
 * Middleware runs in registration order and can short-circuit by responding on
 * the event. Routes support `:param` and `**` catch-all segments, method
 * matching with 405 + `Allow`, and per-app error/hook handling.
 */
import { H3Event, HttpError, json, type EventContext } from "./event";

export type EventHandler = (event: H3Event) => Response | undefined | void | Promise<Response | undefined | void>;

export interface RouteDefinition {
  method: string;
  path: string;
  handler: EventHandler;
  segments: string[];
}

export interface Hooks {
  onRequest?: Array<(event: H3Event) => void | Promise<void>>;
  onResponse?: Array<(event: H3Event, response: Response) => void | Promise<void>>;
  onError?: Array<(error: unknown, event: H3Event) => void | Promise<void>>;
}

export class Router {
  readonly routes: RouteDefinition[] = [];
  readonly middleware: Array<{ path?: string; handler: EventHandler }> = [];

  use(pathOrHandler: string | EventHandler, maybeHandler?: EventHandler): this {
    if (typeof pathOrHandler === "string") {
      if (!maybeHandler) throw new TypeError("use(path, handler) requires a handler");
      this.middleware.push({ path: pathOrHandler, handler: maybeHandler });
    } else {
      this.middleware.push({ handler: pathOrHandler });
    }
    return this;
  }

  add(method: string, path: string, handler: EventHandler): this {
    this.routes.push({ method: method.toUpperCase(), path, handler, segments: splitPath(path) });
    return this;
  }

  get(path: string, handler: EventHandler): this {
    return this.add("GET", path, handler);
  }

  post(path: string, handler: EventHandler): this {
    return this.add("POST", path, handler);
  }

  put(path: string, handler: EventHandler): this {
    return this.add("PUT", path, handler);
  }

  patch(path: string, handler: EventHandler): this {
    return this.add("PATCH", path, handler);
  }

  delete(path: string, handler: EventHandler): this {
    return this.add("DELETE", path, handler);
  }

  head(path: string, handler: EventHandler): this {
    return this.add("HEAD", path, handler);
  }

  all(path: string, handler: EventHandler): this {
    return this.add("*", path, handler);
  }

  /** Finds a matching route, reporting whether only the method differed. */
  match(method: string, pathname: string): { route?: RouteDefinition; params: Record<string, string>; allowed: string[] } {
    const segments = splitPath(pathname);
    const allowed = new Set<string>();
    for (const route of this.routes) {
      const params = matchSegments(route.segments, segments);
      if (!params) continue;
      allowed.add(route.method);
      if (route.method === "*" || route.method === method.toUpperCase()) return { route, params, allowed: [...allowed] };
    }
    return { params: {}, allowed: [...allowed] };
  }
}

export interface AppOptions {
  router?: Router;
  hooks?: Hooks;
  onError?: (error: unknown, event: H3Event) => Response | Promise<Response>;
  /** Runs for requests no route matched. */
  fallback?: EventHandler;
}

export class App {
  readonly router: Router;
  readonly hooks: Hooks;

  constructor(private readonly options: AppOptions = {}) {
    this.router = options.router ?? new Router();
    this.hooks = options.hooks ?? {};
  }

  readonly fetch = async (request: Request, context: EventContext = {}): Promise<Response> => {
    const event = new H3Event(request, context);
    try {
      for (const hook of this.hooks.onRequest ?? []) await hook(event);

      for (const middleware of this.router.middleware) {
        if (middleware.path && !pathMatches(middleware.path, event.url.pathname)) continue;
        const result = await middleware.handler(event);
        if (result) return await this.finish(event, result);
        if (event.handled) return await this.finish(event, event.handled);
      }

      const { route, params, allowed } = this.router.match(event.method, event.url.pathname);
      if (route) {
        event.params = params;
        const result = await route.handler(event);
        return await this.finish(event, result ?? event.handled ?? json({ error: "Handler returned no response" }, { status: 500 }));
      }

      if (allowed.length > 0) {
        return await this.finish(event, json({ error: "Method Not Allowed" }, { status: 405, headers: { allow: allowed.join(", ") } }));
      }

      if (this.options.fallback) {
        const result = await this.options.fallback(event);
        if (result) return await this.finish(event, result);
      }
      return await this.finish(event, json({ error: "Not Found", path: event.url.pathname }, { status: 404 }));
    } catch (error) {
      for (const hook of this.hooks.onError ?? []) await hook(error, event);
      const response = this.options.onError
        ? await this.options.onError(error, event)
        : error instanceof HttpError
          ? json({ error: error.message, data: error.data }, { status: error.status })
          : json({ error: "Internal Server Error" }, { status: 500 });
      return response;
    }
  };

  private async finish(event: H3Event, response: Response): Promise<Response> {
    for (const hook of this.hooks.onResponse ?? []) await hook(event, response);
    return response;
  }
}

export function createApp(options: AppOptions = {}): App {
  return new App(options);
}

export interface ServeOptions {
  port?: number;
  hostname?: string;
  /** Reuse an existing Bun server instead of creating one. */
  app?: App;
}

export interface ServedApp {
  url: string;
  port: number;
  stop(): void;
  app: App;
}

/** Starts a Bun HTTP server around the app (dev and production entry). */
export function serve(app: App, options: ServeOptions = {}): ServedApp {
  const server = Bun.serve({
    port: options.port ?? 3000,
    hostname: options.hostname,
    fetch: (request) => app.fetch(request),
    error: (error) => json({ error: "Internal Server Error", message: (error as Error).message }, { status: 500 }),
  });
  return {
    url: `http://${server.hostname}:${server.port}`,
    port: server.port ?? options.port ?? 3000,
    stop: () => server.stop(true),
    app,
  };
}

function splitPath(path: string): string[] {
  return path.split("?")[0]!.split("/").filter(Boolean);
}

function matchSegments(pattern: string[], segments: string[]): Record<string, string> | undefined {
  const params: Record<string, string> = {};
  for (let index = 0; index < pattern.length; index++) {
    const part = pattern[index]!;
    if (part === "**" || part === "*") {
      params["_"] = segments.slice(index).join("/");
      return params;
    }
    const value = segments[index];
    if (value === undefined) return undefined;
    if (part.startsWith(":")) {
      params[part.slice(1)] = decodeURIComponent(value);
      continue;
    }
    if (part !== value) return undefined;
  }
  return pattern.length === segments.length ? params : undefined;
}

function pathMatches(pattern: string, pathname: string): boolean {
  if (pattern.endsWith("**")) return pathname.startsWith(pattern.slice(0, -2));
  return pathname === pattern || pathname.startsWith(`${pattern}/`);
}
