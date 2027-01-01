// Copyright (c) 2027 onelpawarai. All rights reserved.

import { describe, expect, test } from "bun:test";
import {
  canonicalHeaders,
  canonicalPath,
  canonicalQueryString,
  createCanonicalRequest,
  deriveSigningKey,
  hexEncode,
  hmacSha256,
  normalizePathSegments,
  presignUrl,
  sha256Hex,
  signRequest,
  uriEncode,
} from "../src/sigv4";

const credentials = {
  accessKeyId: "AKIDEXAMPLE",
  secretAccessKey: "wJalrXUtnFEMI/K7MDENG+bPxRfiCYEXAMPLEKEY",
};

describe("uriEncode", () => {
  test("leaves unreserved characters untouched", () => {
    expect(uriEncode("abc-._~XYZ019")).toBe("abc-._~XYZ019");
  });

  test("percent-encodes reserved characters with uppercase hex", () => {
    expect(uriEncode("a b+c/d=e&f")).toBe("a%20b%2Bc%2Fd%3De%26f");
  });

  test("keeps slashes when asked to", () => {
    expect(uriEncode("a/b c", false)).toBe("a/b%20c");
  });

  test("encodes UTF-8 multi-byte characters byte by byte", () => {
    expect(uriEncode("é")).toBe("%C3%A9");
    expect(uriEncode("🚀")).toBe("%F0%9F%9A%80");
  });
});

describe("canonicalQueryString", () => {
  test("sorts by encoded key then value", () => {
    expect(canonicalQueryString({ b: "2", a: "1", c: ["z", "y"] })).toBe("a=1&b=2&c=y&c=z");
  });

  test("encodes keys and values and skips undefined", () => {
    expect(canonicalQueryString({ "x y": "a b", skip: undefined })).toBe("x%20y=a%20b");
  });

  test("accepts URLSearchParams and raw query strings", () => {
    expect(canonicalQueryString(new URLSearchParams("b=2&a=1"))).toBe("a=1&b=2");
    expect(canonicalQueryString("?b=2&a=1")).toBe("a=1&b=2");
  });
});

describe("canonicalHeaders", () => {
  test("lowercases, trims, collapses whitespace and sorts", () => {
    const { canonical, signedHeaders } = canonicalHeaders({ "X-Test": "  a   b  ", Host: "example.com" });
    expect(canonical).toBe("host:example.com\nx-test:a b\n");
    expect(signedHeaders).toBe("host;x-test");
  });

  test("joins duplicate header values with commas", () => {
    const { canonical } = canonicalHeaders({ "x-multi": "one", "X-Multi": "two" });
    expect(canonical).toBe("x-multi:one,two\n");
  });

  test("excludes transport headers that must not be signed", () => {
    const { signedHeaders } = canonicalHeaders({ host: "h", authorization: "x", "user-agent": "y", "x-amzn-trace-id": "z" });
    expect(signedHeaders).toBe("host");
  });
});

describe("path canonicalisation", () => {
  test("normalises dot segments and duplicate slashes", () => {
    expect(normalizePathSegments("/a//b/../c")).toBe("/a/c");
    expect(normalizePathSegments("/a/b/")).toBe("/a/b/");
    expect(normalizePathSegments("/")).toBe("/");
  });

  test("encodes each segment once for non-S3 services", () => {
    expect(canonicalPath("/folder/my key.txt")).toBe("/folder/my%20key.txt");
    expect(canonicalPath("/folder/my%20key.txt")).toBe("/folder/my%20key.txt");
  });

  test("leaves S3 object keys verbatim", () => {
    expect(canonicalPath("/my key/../x", false)).toBe("/my key/../x");
  });
});

describe("signRequest", () => {
  // Vector from the AWS "Examples of the complete Signature Version 4 signing
  // process" documentation (GET ListUsers, iam, us-east-1, 20150830T123600Z).
  const awsVector = signRequest({
    method: "GET",
    url: "https://iam.amazonaws.com/?Action=ListUsers&Version=2010-05-08",
    headers: { "content-type": "application/x-www-form-urlencoded; charset=utf-8" },
    body: "",
    options: {
      region: "us-east-1",
      service: "iam",
      credentials,
      date: new Date("2015-08-30T12:36:00Z"),
    },
  });

  test("matches the documented AWS signature", () => {
    expect(awsVector.signature).toBe("5d672d79c15b13162d9279b0855cfba6789a8edb4c82c400e06b5924a6f2b5d7");
  });

  test("produces the documented canonical request", () => {
    expect(awsVector.canonicalRequest).toBe(
      [
        "GET",
        "/",
        "Action=ListUsers&Version=2010-05-08",
        "content-type:application/x-www-form-urlencoded; charset=utf-8",
        "host:iam.amazonaws.com",
        "x-amz-date:20150830T123600Z",
        "",
        "content-type;host;x-amz-date",
        "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
      ].join("\n"),
    );
  });

  test("builds the documented scope and string to sign", () => {
    expect(awsVector.scope).toBe("20150830/us-east-1/iam/aws4_request");
    expect(awsVector.stringToSign.split("\n").slice(0, 3)).toEqual([
      "AWS4-HMAC-SHA256",
      "20150830T123600Z",
      "20150830/us-east-1/iam/aws4_request",
    ]);
    expect(awsVector.authorization).toContain("Credential=AKIDEXAMPLE/20150830/us-east-1/iam/aws4_request");
    expect(awsVector.authorization).toContain("SignedHeaders=content-type;host;x-amz-date");
  });

  test("adds the session token header for temporary credentials", () => {
    const signed = signRequest({
      method: "GET",
      url: "https://example.amazonaws.com/",
      options: {
        region: "eu-west-1",
        service: "execute-api",
        credentials: { ...credentials, sessionToken: "token-123" },
      },
    });
    expect(signed.headers["x-amz-security-token"]).toBe("token-123");
    expect(signed.signedHeaders).toContain("x-amz-security-token");
  });

  test("S3 signs the payload hash and keeps object keys verbatim", () => {
    const signed = signRequest({
      method: "PUT",
      url: "https://bucket.s3.us-east-1.amazonaws.com/a b/c.txt",
      body: "hello",
      options: { region: "us-east-1", service: "s3", credentials, escapePath: false },
    });
    expect(signed.payloadHash).toBe(sha256Hex("hello"));
    expect(signed.headers["x-amz-content-sha256"]).toBe(signed.payloadHash);
    // The URL parser encodes the space once; S3 signing must not encode again.
    expect(signed.canonicalRequest.split("\n")[1]).toBe("/a%20b/c.txt");
  });

  test("streaming uploads can sign UNSIGNED-PAYLOAD", () => {
    const signed = signRequest({
      method: "PUT",
      url: "https://bucket.s3.us-east-1.amazonaws.com/big.bin",
      options: { region: "us-east-1", service: "s3", credentials, escapePath: false, unsignedPayload: true },
    });
    expect(signed.payloadHash).toBe("UNSIGNED-PAYLOAD");
  });

  test("rejects incomplete credentials", () => {
    expect(() =>
      signRequest({
        method: "GET",
        url: "https://example.com/",
        options: { region: "us-east-1", service: "s3", credentials: { accessKeyId: "", secretAccessKey: "" } },
      }),
    ).toThrow(/access key id/);
  });

  test("accepts relative URLs using the host header", () => {
    const signed = signRequest({
      method: "GET",
      url: "/path",
      headers: { host: "internal.example.com" },
      options: { region: "us-east-1", service: "s3", credentials, date: new Date("2024-01-01T00:00:00Z") },
    });
    expect(signed.canonicalRequest.split("\n")[3]).toContain("host:internal.example.com");
  });
});

describe("presignUrl", () => {
  const presigned = presignUrl({
    method: "GET",
    url: "https://bucket.s3.us-east-1.amazonaws.com/key%20one.txt?versionId=7",
    options: {
      region: "us-east-1",
      service: "s3",
      credentials: { ...credentials, sessionToken: "session" },
      date: new Date("2024-05-01T10:00:00Z"),
      expiresIn: 900,
      escapePath: false,
    },
  });
  const url = new URL(presigned.url);

  test("carries every required query parameter", () => {
    expect(url.searchParams.get("X-Amz-Algorithm")).toBe("AWS4-HMAC-SHA256");
    expect(url.searchParams.get("X-Amz-Credential")).toBe("AKIDEXAMPLE/20240501/us-east-1/s3/aws4_request");
    expect(url.searchParams.get("X-Amz-Date")).toBe("20240501T100000Z");
    expect(url.searchParams.get("X-Amz-Expires")).toBe("900");
    expect(url.searchParams.get("X-Amz-SignedHeaders")).toBe("host");
    expect(url.searchParams.get("X-Amz-Security-Token")).toBe("session");
    expect(url.searchParams.get("versionId")).toBe("7");
    expect(url.searchParams.get("X-Amz-Signature")).toMatch(/^[0-9a-f]{64}$/);
  });

  test("signs the exact query string that will be sent", () => {
    const canonicalQuery = presigned.canonicalRequest.split("\n")[2]!;
    for (const [key, value] of url.searchParams) {
      if (key === "X-Amz-Signature") continue;
      expect(canonicalQuery).toContain(`${encodeURIComponent(key).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)}=`);
      expect(canonicalQuery).toContain(encodeURIComponent(value));
    }
  });

  test("is deterministic for a fixed timestamp", () => {
    const again = presignUrl({
      method: "GET",
      url: "https://bucket.s3.us-east-1.amazonaws.com/key%20one.txt?versionId=7",
      options: {
        region: "us-east-1",
        service: "s3",
        credentials: { ...credentials, sessionToken: "session" },
        date: new Date("2024-05-01T10:00:00Z"),
        expiresIn: 900,
        escapePath: false,
      },
    });
    expect(again.signature).toBe(presigned.signature);
  });

  test("covers extra query parameters", () => {
    const withExtra = presignUrl({
      method: "PUT",
      url: "https://bucket.s3.us-east-1.amazonaws.com/k",
      options: { region: "us-east-1", service: "s3", credentials, expiresIn: 60, escapePath: false, extraQuery: { "x-id": "PutObject" } },
    });
    expect(withExtra.canonicalRequest).toContain("x-id=PutObject");
  });

  test("validates the expiry window", () => {
    expect(() =>
      presignUrl({ method: "GET", url: "https://x/", options: { region: "r", service: "s3", credentials, expiresIn: 0 } }),
    ).toThrow(/expiresIn/);
    expect(() =>
      presignUrl({ method: "GET", url: "https://x/", options: { region: "r", service: "s3", credentials, expiresIn: 604801 } }),
    ).toThrow(/expiresIn/);
  });
});

describe("key derivation", () => {
  test("chains HMACs date → region → service → aws4_request", () => {
    const expected = hmacSha256(
      hmacSha256(hmacSha256(hmacSha256("AWS4secret", "20240101"), "eu-central-1"), "s3"),
      "aws4_request",
    );
    expect(hexEncode(deriveSigningKey("secret", "20240101", "eu-central-1", "s3"))).toBe(hexEncode(expected));
  });

  test("different scopes produce different keys", () => {
    const a = hexEncode(deriveSigningKey("secret", "20240101", "us-east-1", "s3"));
    const b = hexEncode(deriveSigningKey("secret", "20240102", "us-east-1", "s3"));
    const c = hexEncode(deriveSigningKey("secret", "20240101", "us-west-2", "s3"));
    expect(new Set([a, b, c]).size).toBe(3);
  });

  test("createCanonicalRequest matches signRequest output", () => {
    const canonical = createCanonicalRequest({
      method: "get",
      path: "/",
      query: "Action=ListUsers&Version=2010-05-08",
      headers: {
        host: "iam.amazonaws.com",
        "content-type": "application/x-www-form-urlencoded; charset=utf-8",
        "x-amz-date": "20150830T123600Z",
      },
      payloadHash: sha256Hex(""),
    });
    expect(canonical.canonicalRequest).toBe(
      [
        "GET",
        "/",
        "Action=ListUsers&Version=2010-05-08",
        "content-type:application/x-www-form-urlencoded; charset=utf-8",
        "host:iam.amazonaws.com",
        "x-amz-date:20150830T123600Z",
        "",
        "content-type;host;x-amz-date",
        "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
      ].join("\n"),
    );
  });
});
