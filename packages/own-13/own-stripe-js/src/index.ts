// Copyright (c) 2026 onelpawarai. All rights reserved.

export interface StripeJsOptions {
  url?: string
  timeoutMs?: number
  attempts?: number
  loadScript?: (url: string, timeoutMs: number, attempts: number) => Promise<void>
}

export interface RedirectResult {
  error?: { message: string }
}

export interface StripeClientLike {
  redirectToCheckout(options: { sessionId: string }): Promise<RedirectResult>
}

export interface StripeJsEnvironment {
  loadScript?: (url: string, timeoutMs: number, attempts: number) => Promise<void>
  location?: { assign(url: string): void }
  origin?: string
}

export function createStripeClient(publishableKey: string, env: StripeJsEnvironment = {}): StripeClientLike {
  return {
    async redirectToCheckout({ sessionId }) {
      if (!publishableKey.startsWith("pk_")) return { error: { message: "Invalid publishable key" } }
      if (!sessionId.startsWith("cs_")) return { error: { message: "Invalid checkout session id" } }
      const location = env.location ?? (typeof window !== "undefined" ? window.location : undefined)
      if (!location) return { error: { message: "No browser location available" } }
      location.assign(`https://checkout.stripe.com/c/pay/${encodeURIComponent(sessionId)}`)
      return {}
    },
  }
}

export async function loadStripe(publishableKey: string, options: StripeJsOptions = {}): Promise<StripeClientLike> {
  if (!publishableKey.startsWith("pk_")) throw new Error("Invalid Stripe publishable key")
  const url = options.url ?? "https://js.stripe.com/v3/"
  const load = options.loadScript ?? loadScript
  await load(url, options.timeoutMs ?? 10_000, options.attempts ?? 3)
  return createStripeClient(publishableKey)
}

function loadScript(url: string, timeoutMs: number, attempts: number): Promise<void> {
  return new Promise((resolve, reject) => {
    if (typeof document === "undefined") {
      reject(new Error("Stripe.js requires a browser document"))
      return
    }
    let remaining = Math.max(1, attempts)
    const attempt = () => {
      const script = document.createElement("script")
      script.src = url
      script.async = true
      const timer = setTimeout(() => {
        script.remove()
        if (--remaining > 0) attempt()
        else reject(new Error("Stripe.js load timed out"))
      }, timeoutMs)
      script.onload = () => {
        clearTimeout(timer)
        resolve()
      }
      script.onerror = () => {
        clearTimeout(timer)
        script.remove()
        if (--remaining > 0) attempt()
        else reject(new Error("Stripe.js failed to load"))
      }
      document.head.appendChild(script)
    }
    attempt()
  })
}

export function createRpcClient(env: { postMessage?: (data: unknown, origin: string) => void; origin?: string }) {
  const origin = env.origin ?? "https://js.stripe.com"
  return {
    async confirmPayment(clientSecret: string, payload: Record<string, unknown> = {}): Promise<RedirectResult> {
      if (!clientSecret.startsWith("pi_") && !clientSecret.startsWith("seti_")) {
        return { error: { message: "Invalid client secret" } }
      }
      env.postMessage?.({ type: "confirmPayment", clientSecret, payload }, origin)
      return {}
    },
  }
}

export * as StripeJs from "."
