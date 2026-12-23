#!/usr/bin/env node
/**
 * Cross-platform helper to isolate each agent/feature in its own git branch + worktree.
 *
 * Usage:
 *   npm run wt -- add <branch> [base]   Create a sibling worktree on a new or existing branch
 *   npm run wt -- list                  List active worktrees
 *   npm run wt -- remove <branch>       Remove a worktree once its branch is merged
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync } from "node:fs";
import { basename, dirname, resolve } from "node:path";

const [command, branch, base] = process.argv.slice(2);

const git = (args, options = {}) =>
  execFileSync("git", args, { stdio: "pipe", encoding: "utf8", ...options }).trim();

const root = git(["rev-parse", "--show-toplevel"]);
const wtRoot = resolve(dirname(root), basename(root) + "-wt");
const dirName = name => name.replace(/[^a-zA-Z0-9._-]+/g, "-").replace(/^-+|-+$/g, "");

function usage() {
  console.log([
    "Usage:",
    "  npm run wt -- add <branch> [base]   Create an isolated worktree (default base: current HEAD)",
    "  npm run wt -- list                  List active worktrees",
    "  npm run wt -- remove <branch>       Remove a worktree"
  ].join("\n"));
}

if (command === "list") {
  console.log(git(["worktree", "list"]));
  process.exit(0);
}

if (command === "add" && branch) {
  const target = resolve(wtRoot, dirName(branch));
  if (existsSync(target)) {
    console.error("Worktree directory already exists:", target);
    process.exit(1);
  }
  mkdirSync(wtRoot, { recursive: true });
  let exists = false;
  try {
    git(["show-ref", "--verify", "--quiet", "refs/heads/" + branch]);
    exists = true;
  } catch {
    exists = false;
  }
  const args = exists
    ? ["worktree", "add", target, branch]
    : ["worktree", "add", "-b", branch, target, ...(base ? [base] : [])];
  execFileSync("git", args, { stdio: "inherit" });
  console.log("\nWorktree ready at:", target);
  console.log("Next steps:");
  console.log("  cd " + target);
  console.log("  npm ci");
  console.log("  npm run check");
  process.exit(0);
}

if (command === "remove" && branch) {
  const target = resolve(wtRoot, dirName(branch));
  execFileSync("git", ["worktree", "remove", target], { stdio: "inherit" });
  console.log("Removed worktree:", target);
  console.log("Delete the branch once merged with: git branch -d " + branch);
  process.exit(0);
}

usage();
process.exit(command ? 1 : 0);
