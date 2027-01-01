// Copyright (c) 2027 onelpawarai. All rights reserved.

import { describe, expect, test } from "bun:test";
import { createHmac } from "node:crypto";
import {
  type AnyWebhookPayload,
  WebhookVerificationError,
  Webhooks,
  createWebhooks,
  detectEventName,
  signPayload,
  verifySignature,
} from "../src/index";

const SECRET = "s3cret";

function payloadFor(overrides: Record<string, unknown> = {}): string {
  return JSON.stringify({
    action: "opened",
    issue: { number: 7, title: "Bug", state: "open" },
    repository: { full_name: "zyraxon/api" },
    sender: { login: "ada" },
    ...overrides,
  });
}

describe("signatures", () => {
  test("signs payloads with sha256", () => {
    const signature = signPayload(SECRET, "hello");
    expect(signature).toStartWith("sha256=");
    expect(signature).toBe(signPayload(SECRET, "hello"));
  });

  test("verifies valid signatures and rejects invalid ones", () => {
    const payload = payloadFor();
    const signature = signPayload(SECRET, payload);
    expect(verifySignature({ secret: SECRET, payload, signature })).toBe(true);
    expect(verifySignature({ secret: "wrong", payload, signature })).toBe(false);
    expect(verifySignature({ secret: SECRET, payload: payloadFor({ action: "closed" }), signature })).toBe(false);
    expect(verifySignature({ secret: SECRET, payload, signature: null })).toBe(false);
    expect(verifySignature({ secret: SECRET, payload, signature: "sha256=zzzz" })).toBe(false);
    expect(verifySignature({ secret: SECRET, payload, signature: "md5=abc" })).toBe(false);
  });

  test("accepts the legacy sha1 header", () => {
    const payload = "legacy";
    const signature = `sha1=${createHmac("sha1", SECRET).update(payload).digest("hex")}`;
    expect(verifySignature({ secret: SECRET, payload, signature })).toBe(true);
  });
});

describe("dispatch", () => {
  test("routes by event, action and wildcards", async () => {
    const seen: string[] = [];
    const webhooks = new Webhooks()
      .on("issues", () => void seen.push("issues"))
      .on("issues.opened", () => void seen.push("issues.opened"))
      .on("issues.closed,reopened", () => void seen.push("issues.closed"))
      .on("*", () => void seen.push("all"));

    const result = await webhooks.receive({ payload: payloadFor(), event: "issues" });
    expect(result).toMatchObject({ name: "issues", action: "opened", handled: 3, errors: [] });
    expect(seen).toEqual(["issues", "issues.opened", "all"]);
  });

  test("detects the event name when the header is missing", async () => {
    const webhooks = new Webhooks().on("pull_request", () => {});
    const payload = JSON.stringify({ action: "opened", pull_request: { number: 1 } });
    expect(detectEventName(JSON.parse(payload) as AnyWebhookPayload)).toBe("pull_request");
    const result = await webhooks.receive({ payload });
    expect(result.name).toBe("pull_request");
    expect(result.handled).toBe(1);
    expect(detectEventName({ zen: "keep it simple" })).toBe("ping");
    expect(detectEventName({ ref: "refs/heads/main", commits: [] })).toBe("push");
    expect(detectEventName({ foo: "bar" })).toBe("unknown");
  });

  test("collects handler errors without stopping other handlers", async () => {
    const seen: string[] = [];
    const reported: string[] = [];
    const webhooks = createWebhooks({ onError: (error) => reported.push((error as Error).message) })
      .on("issues", () => {
        throw new Error("handler exploded");
      })
      .on("issues", () => void seen.push("second"));

    const result = await webhooks.receive({ payload: payloadFor(), event: "issues" });
    expect(result.handled).toBe(2);
    expect(result.errors).toHaveLength(1);
    expect(seen).toEqual(["second"]);
    expect(reported).toEqual(["handler exploded"]);
    expect(webhooks.errors).toHaveLength(1);
  });

  test("requires a secret to verify when configured", async () => {
    const webhooks = new Webhooks({ secret: SECRET }).on("*", () => {});
    const payload = payloadFor();
    await expect(webhooks.receive({ payload, signature: "sha256=deadbeef" })).rejects.toThrow(WebhookVerificationError);
    const ok = await webhooks.receive({ payload, signature: signPayload(SECRET, payload), event: "issues" });
    expect(ok.handled).toBe(1);
  });

  test("rejects malformed JSON", async () => {
    const webhooks = new Webhooks().on("*", () => {});
    await expect(webhooks.receive({ payload: "{not json", event: "issues" })).rejects.toThrow(/invalid JSON/);
  });
});

describe("fetch handler", () => {
  test("returns 202, 401 and 400 appropriately", async () => {
    const webhooks = new Webhooks({ secret: SECRET }).on("issues.opened", () => {});
    const handler = webhooks.handler();
    const payload = payloadFor();
    const signature = signPayload(SECRET, payload);

    const accepted = await handler(
      new Request("https://hook.test/", {
        method: "POST",
        headers: { "x-hub-signature-256": signature, "x-github-event": "issues", "x-github-delivery": "delivery-1" },
        body: payload,
      }),
    );
    expect(accepted.status).toBe(202);
    expect(await accepted.json()).toEqual({ ok: true, event: "issues", handled: 1 });

    const unauthorized = await handler(
      new Request("https://hook.test/", { method: "POST", headers: { "x-hub-signature-256": "sha256=00", "x-github-event": "issues" }, body: payload }),
    );
    expect(unauthorized.status).toBe(401);

    const badJson = await handler(
      new Request("https://hook.test/", { method: "POST", headers: { "x-hub-signature-256": signPayload(SECRET, "{oops"), "x-github-event": "issues" }, body: "{oops" }),
    );
    expect(badJson.status).toBe(400);
  });
});
