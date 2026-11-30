import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { AgentSummary, Channel, ChannelProject } from "@openbot/contracts/ipc";
import { Effect } from "effect";
import {
  projectDirectoryOfThread,
  setProjectDirectorySource,
  threadWorkingDirectory,
} from "../src/backend/agent/thread-working-directory";
import { effectiveAgentFolders, setChannelFolderSource } from "../src/backend/agent/workspace-sandbox";
import { ChannelStore } from "../src/backend/channel-store";
import { runCauseEffect } from "../src/backend/effect-boundary";
import { OpenBotDatabase } from "../src/backend/openbot-database";
import { createChannelProject } from "../src/main/channel-project";

const outputPath = resolve(".openbot-build", "channel-project-e2e.json");
const CHANNEL_ID = "channel-store-api";
const AGENT_ID = "agent-dev";

interface Check {
  name: string;
  passed: boolean;
  detail: string;
}

function agent(root: string): AgentSummary {
  return {
    id: AGENT_ID,
    name: "Dev",
    title: "",
    description: "",
    notifications: true,
    provider: "claude",
    model: "claude-sonnet-4-5",
    reasoningEffort: "medium",
    threadId: "thread-main",
    workspacePath: join(root, "OpenBot", "Agents", AGENT_ID),
    preview: "",
    updatedAt: null,
    avatarSeed: AGENT_ID,
    avatarHue: null,
    avatarUrl: null,
  };
}

function channel(): Channel {
  return {
    id: CHANNEL_ID,
    name: "store-api",
    title: "Store API",
    instructions: "",
    members: [{ agentId: AGENT_ID }],
    leadAgentId: AGENT_ID,
    archived: false,
    revision: 0,
    createdAt: "2026-11-30T00:00:00.000Z",
  };
}

function withoutProject({ project: _project, ...rest }: Channel): Channel {
  return rest;
}

async function main(): Promise<void> {
  const root = await mkdtemp(join(tmpdir(), "openbot-channel-project-"));
  const checks: Check[] = [];
  const check = (name: string, passed: boolean, detail: string) => checks.push({ name, passed, detail });
  try {
    const dev = agent(root);
    const sharedRoot = join(root, "OpenBot", "Shared");
    const projectPath = join(root, "projects", "store-api");
    await Promise.all([
      mkdir(dev.workspacePath, { recursive: true }),
      mkdir(sharedRoot, { recursive: true }),
      mkdir(projectPath, { recursive: true }),
    ]);
    const projectReal = await realpath(projectPath);
    const database = new OpenBotDatabase(join(root, "data"));
    await runCauseEffect(database.initialize());
    try {
      const store = new ChannelStore(database);
      setChannelFolderSource((agentId) => store.memberFolders(agentId));
      setProjectDirectorySource((threadId) => store.projectDirectoryForThread(threadId));
      store.update(channel());
      const context = store.context(CHANNEL_ID, AGENT_ID);
      database.bindProviderSession({
        threadId: context.threadId,
        provider: "claude",
        externalSessionId: "claude-session-1",
        model: dev.model,
        effort: dev.reasoningEffort,
      });
      let busy = false;
      const project = createChannelProject({
        service: {
          listAgents: () => [dev],
          sharedRoot,
          channels: { store },
          setChannelProject: (channelId: string, next: ChannelProject | null) =>
            Effect.sync((): "set" | "busy" => {
              if (busy) return "busy";
              const current = store.get(channelId);
              store.update(next ? { ...current, project: { path: next.path } } : withoutProject(current));
              return "set";
            }),
        },
        userDataPath: join(root, "user-data"),
      });

      const before = await project.read(CHANNEL_ID);
      check("starts without a project", before.project === null, JSON.stringify(before));
      check(
        "a channel thread works in the agent workspace without a project",
        threadWorkingDirectory(dev, context.threadId) === dev.workspacePath,
        threadWorkingDirectory(dev, context.threadId),
      );

      const picked = await project.inspect(projectPath);
      check(
        "a new project takes the picked directory and its folder name",
        picked.outcome === "picked" && picked.path === projectReal && picked.name === "store-api",
        JSON.stringify(picked),
      );
      const pickedWorkspace = await project.inspect(dev.workspacePath);
      check(
        "a new project cannot use an agent workspace",
        pickedWorkspace.outcome === "refused" && pickedWorkspace.refusal === "protected",
        JSON.stringify(pickedWorkspace),
      );
      const pickedShared = await project.inspect(sharedRoot);
      check(
        "a new project cannot use the shared folder",
        pickedShared.outcome === "refused" && pickedShared.refusal === "protected",
        JSON.stringify(pickedShared),
      );

      const missing = await project.set(CHANNEL_ID, join(root, "projects", "nowhere"));
      check(
        "a missing directory is refused",
        missing.outcome === "refused" && missing.refusal === "missing",
        JSON.stringify(missing),
      );

      const workspace = await project.set(CHANNEL_ID, dev.workspacePath);
      check(
        "a member workspace is refused",
        workspace.outcome === "refused" && workspace.refusal === "protected",
        JSON.stringify(workspace),
      );

      busy = true;
      const refusedBusy = await project.set(CHANNEL_ID, projectPath);
      busy = false;
      check(
        "a busy channel keeps its directory",
        refusedBusy.outcome === "refused" &&
          refusedBusy.refusal === "busy" &&
          store.get(CHANNEL_ID).project === undefined,
        JSON.stringify(refusedBusy),
      );

      const set = await project.set(CHANNEL_ID, projectPath);
      check(
        "the project directory is saved as its real path",
        set.outcome === "set" && store.get(CHANNEL_ID).project?.path === projectReal,
        JSON.stringify(set),
      );
      check(
        "the channel thread works in the project directory",
        threadWorkingDirectory(dev, context.threadId) === projectReal,
        threadWorkingDirectory(dev, context.threadId),
      );
      check(
        "the provider session id finds the project directory",
        projectDirectoryOfThread("claude-session-1") === projectReal,
        String(projectDirectoryOfThread("claude-session-1")),
      );
      check(
        "the main chat stays in the agent workspace",
        threadWorkingDirectory(dev, dev.threadId) === dev.workspacePath,
        threadWorkingDirectory(dev, dev.threadId),
      );
      check(
        "the members get the project directory as a folder",
        effectiveAgentFolders(dev).includes(projectReal),
        JSON.stringify(effectiveAgentFolders(dev)),
      );
      const read = await project.read(CHANNEL_ID);
      check(
        "the project directory reads as found",
        read.project?.path === projectReal && read.project.found,
        JSON.stringify(read),
      );

      const cleared = await project.clear(CHANNEL_ID);
      check(
        "clearing the directory brings the thread back to the agent workspace",
        cleared.outcome === "cleared" &&
          cleared.state.project === null &&
          threadWorkingDirectory(dev, context.threadId) === dev.workspacePath &&
          !effectiveAgentFolders(dev).includes(projectReal),
        JSON.stringify(cleared),
      );
    } finally {
      database.close();
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
  await mkdir(resolve(".openbot-build"), { recursive: true });
  await writeFile(outputPath, `${JSON.stringify({ checks }, null, 2)}\n`);
  const failed = checks.filter((entry) => !entry.passed);
  for (const entry of checks) process.stdout.write(`${entry.passed ? "ok" : "FAILED"} ${entry.name}\n`);
  if (failed.length > 0) {
    process.stderr.write(`${failed.length} of ${checks.length} checks failed. Report: ${outputPath}\n`);
    process.exit(1);
  }
  process.stdout.write(`${checks.length} checks passed. Report: ${outputPath}\n`);
}

await main();
