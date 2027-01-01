// Copyright (c) 2027 onelpawarai. All rights reserved.

import { afterAll, describe, expect, test } from "bun:test";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  type CredentialsProvider,
  assumeRoleCredentials,
  cachedCredentials,
  credentialChain,
  defaultProviderChain,
  ecsCredentials,
  environmentCredentials,
  imdsCredentials,
  loadProfiles,
  parseIni,
  profileCredentialsProvider,
  staticCredentials,
  webIdentityCredentials,
} from "../src/credentials";
import type { AwsCredentials } from "../src/sigv4";
import type { StsClient, StsClientOptions } from "../src/sts";

const servers: Array<ReturnType<typeof Bun.serve>> = [];
afterAll(() => {
  for (const server of servers) server.stop(true);
});

describe("environmentCredentials", () => {
  test("reads the standard variables", async () => {
    const provider = environmentCredentials({ AWS_ACCESS_KEY_ID: "AKIA_ENV", AWS_SECRET_ACCESS_KEY: "env-secret", AWS_SESSION_TOKEN: "tok" })!;
    expect(await provider()).toEqual({ accessKeyId: "AKIA_ENV", secretAccessKey: "env-secret", sessionToken: "tok" });
  });

  test("supports the legacy variable names and returns undefined when incomplete", async () => {
    expect(await environmentCredentials({ AWS_ACCESS_KEY: "a", AWS_SECRET_KEY: "b" })!()).toEqual({
      accessKeyId: "a",
      secretAccessKey: "b",
      sessionToken: undefined,
    });
    expect(environmentCredentials({ AWS_ACCESS_KEY_ID: "only-id" })).toBeUndefined();
    expect(environmentCredentials({})).toBeUndefined();
  });
});

describe("parseIni / loadProfiles", () => {
  test("parses sections, comments and quoted values", () => {
    const ini = parseIni(`
; comment
[default]
aws_access_key_id = AKIA_DEFAULT
aws_secret_access_key="quoted-secret"

[profile role]
role_arn = arn:aws:iam::1:role/x
source_profile = default
`);
    expect(ini.default!.aws_access_key_id).toBe("AKIA_DEFAULT");
    expect(ini.default!.aws_secret_access_key).toBe("quoted-secret");
    expect(ini["profile role"]!.role_arn).toBe("arn:aws:iam::1:role/x");
  });

  test("merges credentials and config files and strips the profile prefix", async () => {
    const dir = await mkdtemp(join(tmpdir(), "own-sts-profiles-"));
    const credentialsFile = join(dir, "credentials");
    const configFile = join(dir, "config");
    await writeFile(
      credentialsFile,
      `[default]\naws_access_key_id=AKIA_DEFAULT\naws_secret_access_key=secret\n\n[deploy]\naws_access_key_id=AKIA_DEPLOY\naws_secret_access_key=deploy-secret\naws_session_token=tok\n`,
    );
    await writeFile(configFile, `[profile deploy]\nregion=eu-central-1\n[profile assume]\nrole_arn=arn:aws:iam::1:role/x\nsource_profile=deploy\nregion=eu-west-1\n`);

    const profiles = await loadProfiles({ credentialsFile, configFile });
    expect(profiles.default).toMatchObject({ accessKeyId: "AKIA_DEFAULT", secretAccessKey: "secret" });
    expect(profiles.deploy).toMatchObject({
      accessKeyId: "AKIA_DEPLOY",
      region: "eu-central-1",
      sessionToken: "tok",
    });
    expect(profiles.assume).toMatchObject({ roleArn: "arn:aws:iam::1:role/x", sourceProfile: "deploy", region: "eu-west-1" });
  });
});

describe("profileCredentialsProvider", () => {
  test("resolves a static profile", async () => {
    const dir = await mkdtemp(join(tmpdir(), "own-sts-static-"));
    const credentialsFile = join(dir, "credentials");
    await writeFile(credentialsFile, `[work]\naws_access_key_id=AKIA_WORK\naws_secret_access_key=work-secret\n`);
    const provider = await profileCredentialsProvider({ credentialsFile, configFile: join(dir, "missing"), profile: "work" });
    expect(await provider!()).toEqual({ accessKeyId: "AKIA_WORK", secretAccessKey: "work-secret", sessionToken: undefined });
  });

  test("returns undefined for an unknown profile", async () => {
    const dir = await mkdtemp(join(tmpdir(), "own-sts-unknown-"));
    expect(await profileCredentialsProvider({ credentialsFile: join(dir, "none"), configFile: join(dir, "none"), profile: "ghost" })).toBeUndefined();
  });

  test("assumes a role from a source profile and passes the external id", async () => {
    const dir = await mkdtemp(join(tmpdir(), "own-sts-role-"));
    const credentialsFile = join(dir, "credentials");
    const configFile = join(dir, "config");
    await writeFile(credentialsFile, `[default]\naws_access_key_id=AKIA_SRC\naws_secret_access_key=src-secret\n`);
    await writeFile(
      configFile,
      `[profile ci]\nrole_arn=arn:aws:iam::123:role/ci\nsource_profile=default\nexternal_id=ext-1\nrole_session_name=runner\nregion=us-west-2\n`,
    );

    const calls: Array<{ options: StsClientOptions; input: unknown }> = [];
    const provider = await profileCredentialsProvider({
      credentialsFile,
      configFile,
      profile: "ci",
      stsClientFactory: (options) =>
        ({
          assumeRole: async (input: unknown) => {
            calls.push({ options, input });
            return {
              credentials: { accessKeyId: "ASIA_ASSUMED", secretAccessKey: "assumed-secret", sessionToken: "assumed-token" },
              assumedRoleUser: { arn: "arn:aws:sts::123:assumed-role/ci/runner", assumedRoleId: "id" },
              responseMetadata: { requestId: "r" },
            };
          },
        }) as unknown as StsClient,
    });

    const credentials = await provider!();
    expect(credentials).toMatchObject({ accessKeyId: "ASIA_ASSUMED", sessionToken: "assumed-token" });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.options.region).toBe("us-west-2");
    expect(calls[0]!.input).toMatchObject({ roleArn: "arn:aws:iam::123:role/ci", externalId: "ext-1", roleSessionName: "runner" });
    expect(await (calls[0]!.options.credentials as CredentialsProvider)()).toMatchObject({ accessKeyId: "AKIA_SRC" });
  });

  test("detects source_profile cycles", async () => {
    const dir = await mkdtemp(join(tmpdir(), "own-sts-cycle-"));
    const configFile = join(dir, "config");
    await writeFile(
      configFile,
      `[profile a]\nrole_arn=arn:aws:iam::1:role/a\nsource_profile=b\n[profile b]\nrole_arn=arn:aws:iam::1:role/b\nsource_profile=a\n`,
    );
    const provider = await profileCredentialsProvider({ credentialsFile: join(dir, "none"), configFile, profile: "a" });
    await expect(provider!()).rejects.toThrow(/cycle/);
  });

  test("runs credential_process and parses its JSON contract", async () => {
    const dir = await mkdtemp(join(tmpdir(), "own-sts-process-"));
    const credentialsFile = join(dir, "credentials");
    await writeFile(credentialsFile, `[proc]\ncredential_process=/usr/local/bin/emit\n`);
    const commands: string[] = [];
    const provider = await profileCredentialsProvider({
      credentialsFile,
      configFile: join(dir, "none"),
      profile: "proc",
      exec: async (command) => {
        commands.push(command);
        return JSON.stringify({
          Version: 1,
          AccessKeyId: "AKIA_PROC",
          SecretAccessKey: "proc-secret",
          SessionToken: "proc-token",
          Expiration: "2030-01-01T00:00:00Z",
        });
      },
    });
    const credentials = await provider!();
    expect(commands).toEqual(["/usr/local/bin/emit"]);
    expect(credentials.accessKeyId).toBe("AKIA_PROC");
    expect(credentials.expiration?.toISOString()).toBe("2030-01-01T00:00:00.000Z");
  });

  test("rejects MFA-protected role profiles explicitly", async () => {
    const dir = await mkdtemp(join(tmpdir(), "own-sts-mfa-"));
    const configFile = join(dir, "config");
    await writeFile(configFile, `[profile mfa]\nrole_arn=arn:aws:iam::1:role/mfa\nsource_profile=default\nmfa_serial=arn:aws:iam::1:mfa/me\n`);
    const credentialsFile = join(dir, "credentials");
    await writeFile(credentialsFile, `[default]\naws_access_key_id=a\naws_secret_access_key=b\n`);
    const provider = await profileCredentialsProvider({ credentialsFile, configFile, profile: "mfa" });
    await expect(provider!()).rejects.toThrow(/requires MFA/);
  });
});

describe("imdsCredentials", () => {
  test("uses IMDSv2 tokens and parses the role credentials", async () => {
    const seen: string[] = [];
    const server = Bun.serve({
      port: 0,
      async fetch(request) {
        const url = new URL(request.url);
        seen.push(`${request.method} ${url.pathname}`);
        if (url.pathname === "/latest/api/token") {
          return new Response("imds-token", { status: 200 });
        }
        if (request.headers.get("x-aws-ec2-metadata-token") !== "imds-token") {
          return new Response("unauthorized", { status: 401 });
        }
        if (url.pathname === "/latest/meta-data/iam/security-credentials/") return new Response("app-role\n");
        if (url.pathname === "/latest/meta-data/iam/security-credentials/app-role") {
          return Response.json({
            AccessKeyId: "ASIA_IMDS",
            SecretAccessKey: "imds-secret",
            Token: "imds-session",
            Expiration: "2030-01-01T00:00:00Z",
          });
        }
        return new Response("not found", { status: 404 });
      },
    });
    servers.push(server);

    const provider = imdsCredentials({ endpoint: `http://127.0.0.1:${server.port}` });
    const credentials = await provider();
    expect(credentials).toMatchObject({ accessKeyId: "ASIA_IMDS", sessionToken: "imds-session" });
    expect(credentials.expiration).toBeInstanceOf(Date);
    expect(seen).toEqual([
      "PUT /latest/api/token",
      "GET /latest/meta-data/iam/security-credentials/",
      "GET /latest/meta-data/iam/security-credentials/app-role",
    ]);
  });

  test("falls back to IMDSv1 when the token endpoint is unavailable", async () => {
    const server = Bun.serve({
      port: 0,
      fetch(request) {
        const url = new URL(request.url);
        if (url.pathname === "/latest/api/token") return new Response("nope", { status: 404 });
        if (url.pathname.endsWith("/security-credentials/")) return new Response("role");
        if (url.pathname.endsWith("/security-credentials/role")) {
          return Response.json({ AccessKeyId: "ASIA_V1", SecretAccessKey: "v1" });
        }
        return new Response("", { status: 404 });
      },
    });
    servers.push(server);
    const credentials = await imdsCredentials({ endpoint: `http://127.0.0.1:${server.port}` })();
    expect(credentials.accessKeyId).toBe("ASIA_V1");
    expect(credentials.sessionToken).toBeUndefined();
  });

  test("surfaces a typed failure when no role is attached", async () => {
    const server = Bun.serve({ port: 0, fetch: () => new Response("") });
    servers.push(server);
    await expect(imdsCredentials({ endpoint: `http://127.0.0.1:${server.port}` })()).rejects.toThrow(/no instance role/);
  });
});

describe("ecsCredentials", () => {
  test("resolves relative URIs and sends the authorization token", async () => {
    const server = Bun.serve({
      port: 0,
      fetch(request) {
        if (request.headers.get("authorization") !== "Bearer task") return new Response("denied", { status: 403 });
        return Response.json({ AccessKeyId: "ASIA_ECS", SecretAccessKey: "ecs", Token: "ecs-token" });
      },
    });
    servers.push(server);
    const provider = ecsCredentials({
      env: {
        AWS_CONTAINER_CREDENTIALS_RELATIVE_URI: "/v2/credentials/abc",
        AWS_CONTAINER_AUTHORIZATION_TOKEN: "Bearer task",
      },
      endpoint: `http://127.0.0.1:${server.port}`,
    })!;
    expect(await provider()).toMatchObject({ accessKeyId: "ASIA_ECS", sessionToken: "ecs-token" });
  });

  test("returns undefined without container environment variables", () => {
    expect(ecsCredentials({ env: {} })).toBeUndefined();
  });
});

describe("webIdentityCredentials", () => {
  test("reads the token file and exchanges it for credentials", async () => {
    const dir = await mkdtemp(join(tmpdir(), "own-sts-webid-"));
    const tokenFile = join(dir, "token");
    await writeFile(tokenFile, "  jwt-token-value  \n");
    const seen: unknown[] = [];
    const provider = webIdentityCredentials({
      env: { AWS_ROLE_ARN: "arn:aws:iam::1:role/web", AWS_WEB_IDENTITY_TOKEN_FILE: tokenFile, AWS_ROLE_SESSION_NAME: "irsa" },
      stsClientFactory: () =>
        ({
          assumeRoleWithWebIdentity: async (input: unknown) => {
            seen.push(input);
            return { credentials: { accessKeyId: "ASIA_WEB", secretAccessKey: "web" } };
          },
        }) as unknown as StsClient,
    });
    expect((await provider!()).accessKeyId).toBe("ASIA_WEB");
    expect(seen[0]).toMatchObject({ roleArn: "arn:aws:iam::1:role/web", webIdentityToken: "jwt-token-value", roleSessionName: "irsa" });
  });
});

describe("assumeRoleCredentials", () => {
  test("uses the provided source credentials", async () => {
    const seen: unknown[] = [];
    const provider = assumeRoleCredentials({
      roleArn: "arn:aws:iam::1:role/x",
      credentials: { accessKeyId: "AKIA", secretAccessKey: "s" },
      stsClientFactory: () =>
        ({
          assumeRole: async (input: unknown) => {
            seen.push(input);
            return { credentials: { accessKeyId: "ASIA", secretAccessKey: "s2" } };
          },
        }) as unknown as StsClient,
    });
    expect((await provider()).accessKeyId).toBe("ASIA");
    expect(seen).toHaveLength(1);
  });
});

describe("cachedCredentials", () => {
  test("reuses valid credentials and refreshes after expiry", async () => {
    let now = new Date("2030-01-01T00:00:00Z");
    let calls = 0;
    const provider = cachedCredentials(
      async () => {
        calls += 1;
        return {
          accessKeyId: `AKIA_${calls}`,
          secretAccessKey: "s",
          expiration: new Date(now.getTime() + 10 * 60 * 1000),
        } as AwsCredentials;
      },
      { clock: () => now, expirationSkewMs: 5 * 60 * 1000 },
    );

    expect((await provider()).accessKeyId).toBe("AKIA_1");
    expect((await provider()).accessKeyId).toBe("AKIA_1");
    expect(calls).toBe(1);

    now = new Date(now.getTime() + 6 * 60 * 1000);
    expect((await provider()).accessKeyId).toBe("AKIA_2");
    expect(calls).toBe(2);
  });

  test("collapses concurrent refreshes into one call", async () => {
    let calls = 0;
    const provider = cachedCredentials(async () => {
      calls += 1;
      await Bun.sleep(10);
      return { accessKeyId: `AKIA_${calls}`, secretAccessKey: "s" };
    });
    const [a, b, c] = await Promise.all([provider(), provider(), provider()]);
    expect(calls).toBe(1);
    expect(a.accessKeyId).toBe("AKIA_1");
    expect(b.accessKeyId).toBe("AKIA_1");
    expect(c.accessKeyId).toBe("AKIA_1");
  });

  test("refreshes credentials without expiry after the configured interval", async () => {
    let now = 0;
    let calls = 0;
    const provider = cachedCredentials(
      async () => {
        calls += 1;
        return { accessKeyId: `AKIA_${calls}`, secretAccessKey: "s" };
      },
      { clock: () => new Date(now), refreshIntervalMs: 1000 },
    );
    await provider();
    now = 500;
    await provider();
    expect(calls).toBe(1);
    now = 1500;
    await provider();
    expect(calls).toBe(2);
  });

  test("propagates provider failures and retries on the next call", async () => {
    let calls = 0;
    const provider = cachedCredentials(async () => {
      calls += 1;
      if (calls === 1) throw new Error("cold failure");
      return { accessKeyId: "AKIA_OK", secretAccessKey: "s" };
    });
    await expect(provider()).rejects.toThrow("cold failure");
    expect((await provider()).accessKeyId).toBe("AKIA_OK");
  });
});

describe("credentialChain", () => {
  test("falls through failing providers and reports every reason", async () => {
    const entries = [
      { name: "env", provider: async () => Promise.reject(new Error("missing env")) },
      { name: "profile", provider: async () => ({ accessKeyId: "", secretAccessKey: "" }) },
    ];
    const chain = credentialChain(entries);
    expect(chain.entries).toEqual(["env", "profile"]);
    await expect(chain.provider()).rejects.toThrow(/env: missing env; profile: provider returned no credentials/);
  });

  test("returns the first working provider", async () => {
    const chain = credentialChain([
      { name: "a", provider: async () => Promise.reject(new Error("no")) },
      { name: "b", provider: async () => ({ accessKeyId: "AKIA_B", secretAccessKey: "s" }) },
    ]);
    expect((await chain.provider()).accessKeyId).toBe("AKIA_B");
  });

  test("requires at least one provider", () => {
    expect(() => credentialChain([])).toThrow(/at least one provider/);
  });
});

describe("defaultProviderChain", () => {
  test("prefers environment credentials and records the resolution order", async () => {
    const chain = await defaultProviderChain({
      env: { AWS_ACCESS_KEY_ID: "AKIA_ENV", AWS_SECRET_ACCESS_KEY: "s", AWS_EC2_METADATA_DISABLED: "true" },
      homeDir: "/nonexistent",
    });
    expect(chain.entries).toEqual(["environment"]);
    expect((await chain.provider()).accessKeyId).toBe("AKIA_ENV");
  });

  test("includes explicit credentials first and skips IMDS when disabled", async () => {
    const chain = await defaultProviderChain({
      credentials: { accessKeyId: "AKIA_EXPLICIT", secretAccessKey: "s" },
      env: { AWS_EC2_METADATA_DISABLED: "true" },
      homeDir: "/nonexistent",
    });
    expect(chain.entries[0]).toBe("explicit");
    expect(chain.entries).not.toContain("imds");
    expect((await chain.provider()).accessKeyId).toBe("AKIA_EXPLICIT");
  });

  test("adds IMDS when enabled", async () => {
    const chain = await defaultProviderChain({ env: {}, homeDir: "/nonexistent", imdsEndpoint: "http://127.0.0.1:1" });
    expect(chain.entries).toEqual(["imds"]);
  });

  test("static credentials are copied, not shared", async () => {
    const source = { accessKeyId: "AKIA", secretAccessKey: "s" };
    const provider = staticCredentials(source);
    source.accessKeyId = "MUTATED";
    expect((await provider()).accessKeyId).toBe("AKIA");
  });
});
