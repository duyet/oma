/**
 * Which `deploy-*.yml` workflows should run for a set of changed files.
 *
 * Why this exists: `automerge.yml` merges with GITHUB_TOKEN, and GitHub does
 * not start workflows from events created by GITHUB_TOKEN (the documented
 * exceptions are workflow_dispatch and repository_dispatch). So a merged
 * PR never fires the `on: push` deploy workflows, and prod stops getting
 * updates. automerge.yml dispatches the matching deploys itself after the
 * merge, using this module to pick them.
 *
 * The path filters are read from each workflow's own `on.push.paths`, so the
 * workflow files stay the single source of truth. Only the two pattern
 * shapes those filters use are supported: `dir/**` and an exact file path.
 * Anything else throws, so a new glob cannot silently stop matching.
 */

/** Extracts the `on.push.paths` list from a workflow file's text. */
export function parsePushPaths(workflowYaml) {
  const lines = workflowYaml.split("\n");
  const push = lines.findIndex((l) => /^ {2}push:\s*$/.test(l));
  if (push === -1) return [];
  const paths = [];
  let inPaths = false;
  for (const line of lines.slice(push + 1)) {
    if (/^\S/.test(line) || /^ {2}\S/.test(line)) break; // left the push block
    if (/^\s*(#.*)?$/.test(line)) continue;
    if (/^ {4}paths:\s*$/.test(line)) {
      inPaths = true;
      continue;
    }
    if (!inPaths) continue;
    const item = line.match(/^ {6}-\s+['"]?([^'"#]+?)['"]?\s*(#.*)?$/);
    if (!item) break;
    paths.push(item[1]);
  }
  return paths;
}

/** Matches one `paths:` pattern (`dir/**` or an exact file) against a file. */
export function pathMatches(pattern, file) {
  const glob = pattern.endsWith("/**");
  const literal = glob ? pattern.slice(0, -2) : pattern;
  if (/[*?[\]!{}]/.test(literal)) {
    throw new Error(`unsupported path pattern: ${pattern}`);
  }
  return glob ? file.startsWith(literal) : file === literal;
}

/**
 * @param {{name: string, yaml: string}[]} workflows  deploy workflow files
 * @param {string[]} changedFiles  repo-relative paths changed by the merge
 * @returns {string[]} names of the workflows whose push filter matches
 */
export function workflowsToDispatch(workflows, changedFiles) {
  return workflows
    .filter(({ yaml }) =>
      parsePushPaths(yaml).some((pattern) =>
        changedFiles.some((file) => pathMatches(pattern, file)),
      ),
    )
    .map(({ name }) => name);
}
