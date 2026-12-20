/** HTTP server on Bun.serve with path params, middleware and graceful shutdown. */

export interface ServerRequest {
  method: string
  path: string
  url: URL
  params: Record<string, string>
  query: Record<string, string>
  headers: Headers
  body: () => Promise<unknown>
  raw: Request
}

export type ServerHandler = (request: ServerRequest) => Promise<Response> | Response

export interface Middleware {
  (request: ServerRequest, next: () => Promise<Response>): Promise<Response>
}

export class HttpError extends Error {
  readonly status: number
  readonly code: string
  constructor(status: number, message: string, code = "HTTP_ERROR") {
    super(message)
    this.name = "HttpError"
    this.status = status
    this.code = code
  }
}

interface Route {
  method: string
  segments: string[]
  handler: ServerHandler
}

export interface ListenOptions {
  port?: number
  hostname?: string
  onError?: (error: unknown, request: ServerRequest) => Response | Promise<Response>
}

export class HttpServer {
  private readonly routes: Route[] = []
  private readonly middleware: Middleware[] = []
  private server: ReturnType<typeof Bun.serve> | undefined
  private readonly onError: (error: unknown, request: ServerRequest) => Response | Promise<Response>

  constructor(options: { onError?: ListenOptions["onError"] } = {}) {
    this.onError = options.onError ?? ((error) => this.defaultErrorResponse(error))
  }

  route(method: string, path: string, handler: ServerHandler): this {
    this.routes.push({
      method: method.toUpperCase(),
      segments: path.split("/").filter(Boolean),
      handler,
    })
    return this
  }

  get(path: string, handler: ServerHandler): this {
    return this.route("GET", path, handler)
  }

  post(path: string, handler: ServerHandler): this {
    return this.route("POST", path, handler)
  }

  put(path: string, handler: ServerHandler): this {
    return this.route("PUT", path, handler)
  }

  delete(path: string, handler: ServerHandler): this {
    return this.route("DELETE", path, handler)
  }

  use(middleware: Middleware): this {
    this.middleware.push(middleware)
    return this
  }

  listen(options: ListenOptions = {}): { url: string; port: number } {
    if (this.server) throw new HttpError(500, "server already listening", "ALREADY_LISTENING")
    this.server = Bun.serve({
      port: options.port ?? 0,
      hostname: options.hostname ?? "127.0.0.1",
      fetch: (raw) => this.handle(raw),
      error: (error) => this.defaultErrorResponse(error),
    })
    const port = this.server.port ?? 0
    return { url: `http://${this.server.hostname}:${port}`, port }
  }

  get url(): string {
    if (!this.server) throw new HttpError(500, "server is not listening", "NOT_LISTENING")
    return `http://${this.server.hostname}:${this.server.port}`
  }

  async stop(closeActive = true): Promise<void> {
    if (!this.server) return
    await this.server.stop(closeActive)
    this.server = undefined
  }

  private async handle(raw: Request): Promise<Response> {
    const url = new URL(raw.url)
    const path = url.pathname
    const matched = this.match(raw.method.toUpperCase(), path)
    const request: ServerRequest = {
      method: raw.method.toUpperCase(),
      path,
      url,
      params: matched?.params ?? {},
      query: Object.fromEntries(url.searchParams),
      headers: raw.headers,
      body: async () => {
        const text = await raw.text()
        if (!text) return undefined
        try {
          return JSON.parse(text)
        } catch {
          return text
        }
      },
      raw,
    }

    const terminal = matched
      ? () => matched.route.handler(request)
      : () => Response.json({ error: { code: "NOT_FOUND", message: `no route for ${request.method} ${path}` } }, { status: 404 })

    const dispatch = async (index: number): Promise<Response> => {
      const middleware = this.middleware[index]
      if (!middleware) return terminal()
      return middleware(request, () => dispatch(index + 1))
    }

    try {
      return await dispatch(0)
    } catch (error) {
      return this.onError(error, request)
    }
  }

  private match(method: string, path: string): { route: Route; params: Record<string, string> } | undefined {
    const segments = path.split("/").filter(Boolean)
    for (const route of this.routes) {
      if (route.method !== method && route.method !== "*") continue
      if (route.segments.length !== segments.length) continue
      const params: Record<string, string> = {}
      let ok = true
      for (const [index, expected] of route.segments.entries()) {
        const actual = segments[index]!
        if (expected.startsWith(":")) params[expected.slice(1)] = decodeURIComponent(actual)
        else if (expected !== actual) {
          ok = false
          break
        }
      }
      if (ok) return { route, params }
    }
    return undefined
  }

  private defaultErrorResponse(error: unknown): Response {
    if (error instanceof HttpError) {
      return Response.json({ error: { code: error.code, message: error.message } }, { status: error.status })
    }
    return Response.json(
      { error: { code: "INTERNAL", message: (error as Error)?.message ?? "internal error" } },
      { status: 500 },
    )
  }
}

export function makeHttpServer(options: { onError?: ListenOptions["onError"] } = {}): HttpServer {
  return new HttpServer(options)
}
