// Copyright (c) 2027 onelpawarai. All rights reserved.

import { afterAll, beforeAll, describe, test } from "bun:test"
import { expect, startTestServer, type TestServer } from "../../testkit/src/index.ts"
import { mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import {
  CredentialsError,
  assertCredentials,
  assumeRole,
  defaultProvider,
  fromContainerMetadata,
  fromEnv,
  fromIni,
  fromInstanceMetadata,
  isExpired,
  loadProfiles,
  memoizeProvider,
  parseAssumeRoleXml,
  parseIni,
} from "@zyraxon-ai/own-aws-credentials"

const ENV_KEYS = ["AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY", "AWS_SESSION_TOKEN", "AWS_PROFILE", "AWS_REGION", "AWS_CONFIG_FILE", "AWS_SHARED_CREDENTIALS_FILE", "AWS_CONTAINER_CREDENTIALS_RELATIVE_URI"]

let dir: string
let saved: Record<string, string | undefined> = {}

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "own-aws-"))
  for (const key of ENV_KEYS) {
    saved[key] = process.env[key]
    delete process.env[key]
  }
})

afterAll(async () => {
  for (const key of ENV_KEYS) {
    if (saved[key] === undefined) delete process.env[key]
    else process.env[key] = saved[key]
  }
  await rm(dir, { recursive: true, force: true })
})

describe("ini parsing", () => {
  test("parses profiles, comments and profile prefixes", () => {
    const profiles = parseIni(`
# comment
[default]
aws_access_key_id = AKIA_DEFAULT
aws_secret_access_key = secret
region = eu-west-1

[profile dev]
aws_access_key_id=AKIA_DEV
aws_secret_access_key = devsecret
; trailing comment
`)
    expect(profiles.map((profile) => profile.name)).toEqual(["default", "dev"])
    expect(profiles[0]!.values.aws_access_key_id).toBe("AKIA_DEFAULT")
    expect(profiles[1]!.values.aws_secret_access_key).toBe("devsecret")
  })

  test("loads and merges config + credentials files", async () => {
    const config = join(dir, "config")
    const credentials = join(dir, "credentials")
    await writeFile(config, "[profile prod]\nregion = us-west-2\naws_access_key_id = AKIA_PROD\n")
    await writeFile(credentials, "[prod]\naws_secret_access_key = prodsecret\naws_session_token = tok\n")
    const profiles = await loadProfiles({ config, credentials })
    expect(profiles.get("prod")).toEqual({
      region: "us-west-2",
      aws_access_key_id: "AKIA_PROD",
      aws_secret_access_key: "prodsecret",
      aws_session_token: "tok",
    })
    const provider = fromIni({ profile: "prod", paths: { config, credentials } })
    expect(await provider()).toEqual({
      accessKeyId: "AKIA_PROD",
      secretAccessKey: "prodsecret",
      sessionToken: "tok",
      region: "us-west-2",
    })
    await expect(fromIni({ profile: "missing", paths: { config, credentials } })()).rejects.toThrow(CredentialsError)
  })
})

describe("environment provider", () => {
  test("reads static credentials", async () => {
    const credentials = await fromEnv({
      AWS_ACCESS_KEY_ID: "AKIA_ENV",
      AWS_SECRET_ACCESS_KEY: "envsecret",
      AWS_SESSION_TOKEN: "session",
      AWS_REGION: "ap-south-1",
    })()
    expect(credentials).toEqual({
      accessKeyId: "AKIA_ENV",
      secretAccessKey: "envsecret",
      sessionToken: "session",
      region: "ap-south-1",
    })
  })

  test("fails when the key pair is incomplete", async () => {
    await expect(fromEnv({ AWS_ACCESS_KEY_ID: "only" })()).rejects.toThrow(CredentialsError)
  })
})

describe("metadata providers", () => {
  let server: TestServer
  let base: string
  const roleBody = {
    AccessKeyId: "ASIA_IMDS",
    SecretAccessKey: "imds-secret",
    Token: "imds-token",
    Expiration: new Date(Date.now() + 3_600_000).toISOString(),
  }

  beforeAll(async () => {
    server = await startTestServer(async (request) => {
        const url = new URL(request.url)
        if (url.pathname === "/latest/api/token" && request.method === "PUT") return new Response("imds-token-v2")
        if (url.pathname === "/latest/meta-data/iam/security-credentials/") return new Response("my-role\n")
        if (url.pathname === "/latest/meta-data/iam/security-credentials/my-role") return Response.json(roleBody)
        if (url.pathname === "/latest/meta-data/placement/region") return new Response("us-east-2")
        if (url.pathname === "/ecs-creds") {
          if (request.headers.get("authorization") !== "Bearer ecs") return new Response("denied", { status: 401 })
          return Response.json({
            AccessKeyId: "ASIA_ECS",
            SecretAccessKey: "ecs-secret",
            Token: "ecs-token",
            Expiration: new Date(Date.now() + 3_600_000).toISOString(),
          })
        }
        return new Response("not found", { status: 404 })
    })
    base = server.url
  })

  afterAll(async () => {
    await server.close()
  })

  test("IMDSv2 token flow returns instance role credentials", async () => {
    const credentials = await fromInstanceMetadata({ host: base })()
    expect(credentials.accessKeyId).toBe("ASIA_IMDS")
    expect(credentials.sessionToken).toBe("imds-token")
    expect(isExpired(credentials)).toBe(false)
  })

  test("container provider sends the authorization token", async () => {
    const credentials = await fromContainerMetadata({
      AWS_CONTAINER_CREDENTIALS_FULL_URI: `${base}/ecs-creds`,
      AWS_CONTAINER_AUTHORIZATION_TOKEN: "Bearer ecs",
    })()
    expect(credentials.accessKeyId).toBe("ASIA_ECS")
    await expect(fromContainerMetadata({ AWS_CONTAINER_CREDENTIALS_FULL_URI: `${base}/ecs-creds` })()).rejects.toThrow()
    await expect(fromContainerMetadata({})()).rejects.toThrow(CredentialsError)
  })
})

describe("assumeRole", () => {
  test("parses STS XML", () => {
    const xml = `<AssumeRoleResponse><AssumeRoleResult><Credentials>
      <AccessKeyId>ASIA_TEMP</AccessKeyId><SecretAccessKey>temp-secret</SecretAccessKey>
      <SessionToken>temp-token</SessionToken><Expiration>2030-01-01T00:00:00Z</Expiration>
    </Credentials><AssumedRoleUser><AssumedRoleId>AROA:session</AssumedRoleId></AssumedRoleUser></AssumeRoleResult></AssumeRoleResponse>`
    const parsed = parseAssumeRoleXml(xml)
    expect(parsed.accessKeyId).toBe("ASIA_TEMP")
    expect(parsed.sessionToken).toBe("temp-token")
    expect(parsed.expiration).toBe(Date.parse("2030-01-01T00:00:00Z"))
    expect(() => parseAssumeRoleXml("<Empty/>")).toThrow(CredentialsError)
  })

  test("exchanges source credentials for a role session", async () => {
    const seen: { url: string; body: string }[] = []
    const provider = assumeRole({
      roleArn: "arn:aws:iam::123456789012:role/Deploy",
      roleSessionName: "test-session",
      externalId: "ext-1",
      region: "us-east-1",
      source: async () => ({ accessKeyId: "AKIA_SRC", secretAccessKey: "src-secret" }),
      sts: async (request) => {
        seen.push({ url: request.url, body: request.body })
        return {
          status: 200,
          body: `<Credentials><AccessKeyId>ASIA_ROLE</AccessKeyId><SecretAccessKey>role-secret</SecretAccessKey><SessionToken>role-token</SessionToken></Credentials>`,
        }
      },
    })
    const credentials = await provider()
    expect(credentials.accessKeyId).toBe("ASIA_ROLE")
    expect(credentials.region).toBe("us-east-1")
    expect(seen[0]!.url).toContain("sts.us-east-1.amazonaws.com")
    const params = new URLSearchParams(seen[0]!.body)
    expect(params.get("Action")).toBe("AssumeRole")
    expect(params.get("RoleArn")).toContain("role/Deploy")
    expect(params.get("ExternalId")).toBe("ext-1")
    expect(params.get("RoleSessionName")).toBe("test-session")
  })

  test("surfaces STS failures", async () => {
    const provider = assumeRole({
      roleArn: "arn:aws:iam::1:role/X",
      source: async () => ({ accessKeyId: "a", secretAccessKey: "b" }),
      sts: async () => ({ status: 403, body: "<Error>AccessDenied</Error>" }),
    })
    await expect(provider()).rejects.toThrow(CredentialsError)
  })
})

describe("provider chain and caching", () => {
  test("falls back from env to shared profile", async () => {
    const config = join(dir, "chain-config")
    const credentialsPath = join(dir, "chain-credentials")
    await writeFile(config, "[default]\nregion = eu-central-1\n")
    await writeFile(credentialsPath, "[default]\naws_access_key_id = AKIA_CHAIN\naws_secret_access_key = chain-secret\n")
    const provider = defaultProvider({
      env: {},
      disableMetadata: true,
      paths: { config, credentials: credentialsPath },
    })
    const credentials = await provider()
    expect(credentials.accessKeyId).toBe("AKIA_CHAIN")
    expect(credentials.region).toBe("eu-central-1")

    const envFirst = defaultProvider({
      env: { AWS_ACCESS_KEY_ID: "AKIA_ENVFIRST", AWS_SECRET_ACCESS_KEY: "s", AWS_REGION: "us-east-1" },
      disableMetadata: true,
      paths: { config, credentials: credentialsPath },
    })
    expect((await envFirst()).accessKeyId).toBe("AKIA_ENVFIRST")

    const empty = defaultProvider({ env: {}, disableMetadata: true, paths: { config: join(dir, "nope"), credentials: join(dir, "nope2") } })
    await expect(empty()).rejects.toThrow(CredentialsError)
  })

  test("memoizes until expiry and deduplicates concurrent calls", async () => {
    let calls = 0
    const issued: Array<{ expiration?: number }> = []
    const provider = memoizeProvider(async () => {
      calls++
      await new Promise((resolve) => setTimeout(resolve, 5))
      const credentials = { accessKeyId: `key-${calls}`, secretAccessKey: "secret", expiration: Date.now() + 3_600_000 }
      issued.push(credentials)
      return credentials
    })
    const [first, second] = await Promise.all([provider(), provider()])
    expect(first.accessKeyId).toBe("key-1")
    expect(second.accessKeyId).toBe("key-1")
    expect(calls).toBe(1)
    await provider()
    expect(calls).toBe(1)
    issued[0]!.expiration = Date.now() - 1000
    const refreshed = await provider()
    expect(refreshed.accessKeyId).toBe("key-2")
    expect(calls).toBe(2)
    expect(() => assertCredentials({ accessKeyId: "", secretAccessKey: "" })).toThrow(CredentialsError)
  })
})
