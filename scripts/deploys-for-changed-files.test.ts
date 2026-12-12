import { describe, expect, it } from "vitest";

import {
  parsePushPaths,
  pathMatches,
  workflowsToDispatch,
} from "./deploys-for-changed-files.mjs";

// Tests run inside workerd, which has no filesystem; Vite inlines the files.
const rawWorkflows = import.meta.glob<string>("../.github/workflows/deploy-*.yml", {
  query: "?raw",
  import: "default",
  eager: true,
});
const deployWorkflows = Object.entries(rawWorkflows).map(([path, yaml]) => ({
  name: path.split("/").pop()!,
  yaml,
}));

describe("parsePushPaths", () => {
  // If a workflow's filter shape changes and the parser stops seeing it, the
  // automerge dispatch would silently never deploy that worker. Pin every
  // real deploy workflow here so that shows up as a test failure instead.
  it.each(deployWorkflows)("reads a non-empty push filter from $name", ({ yaml }) => {
    expect(parsePushPaths(yaml).length).toBeGreaterThan(0);
  });

  it("reads the filter of deploy-main.yml, skipping comments", () => {
    const main = deployWorkflows.find((w) => w.name === "deploy-main.yml")!;
    const paths = parsePushPaths(main.yaml);
    expect(paths).toContain("apps/main/**");
    expect(paths).toContain("packages/**");
    expect(paths).toContain(".github/workflows/deploy-main.yml");
    expect(paths.some((p) => p.startsWith("#"))).toBe(false);
  });

  it("returns [] for a workflow with no push filter", () => {
    expect(parsePushPaths("on:\n  workflow_dispatch:\n")).toEqual([]);
  });
});

describe("pathMatches", () => {
  it("matches dir/** by prefix and exact paths by equality", () => {
    expect(pathMatches("apps/main/**", "apps/main/src/index.ts")).toBe(true);
    expect(pathMatches("apps/main/**", "apps/main-node/src/index.ts")).toBe(false);
    expect(pathMatches("pnpm-lock.yaml", "pnpm-lock.yaml")).toBe(true);
    expect(pathMatches("pnpm-lock.yaml", "apps/x/pnpm-lock.yaml")).toBe(false);
  });

  it.each(["apps/*/src/**", "**/*.ts", "apps/main/*.ts", "!apps/main/**"])(
    "throws on unsupported pattern %s instead of silently not matching",
    (pattern) => {
      expect(() => pathMatches(pattern, "apps/main/a.ts")).toThrow(/unsupported/);
    },
  );
});

describe("workflowsToDispatch", () => {
  it("dispatches deploy-main for an apps/main change, and no other app deploy", () => {
    expect(workflowsToDispatch(deployWorkflows, ["apps/main/src/index.ts"])).toEqual([
      "deploy-main.yml",
    ]);
  });

  it("dispatches every worker deploy for a packages/** change", () => {
    const names = workflowsToDispatch(deployWorkflows, ["packages/shared/src/env.ts"]);
    expect(names).toEqual(
      expect.arrayContaining(["deploy-main.yml", "deploy-agent.yml", "deploy-integrations.yml"]),
    );
    expect(names).not.toContain("deploy-docs.yml");
  });

  it("dispatches only the docs deploy for a docs-site change", () => {
    expect(workflowsToDispatch(deployWorkflows, ["apps/docs/src/content/a.mdx"])).toEqual([
      "deploy-docs.yml",
    ]);
  });

  it("dispatches nothing when no deploy path changed", () => {
    expect(workflowsToDispatch(deployWorkflows, ["README.md", "docs/rfc.md"])).toEqual([]);
  });
});
