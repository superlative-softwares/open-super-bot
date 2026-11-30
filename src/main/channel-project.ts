import { basename } from "node:path";
import type { Channel, ChannelProjectChange, ChannelProjectState, ProjectDirectoryPick } from "@openbot/contracts/ipc";
import type { AgentService } from "../backend/agent-service";
import type { ChannelStore } from "../backend/channel-store";
import { runCauseEffect } from "../backend/effect-boundary";
import { isDirectory, isProtectedFolder, realFolder } from "./agent-folders";
import { oneAtATimePerKey } from "./ipc/one-at-a-time";

export interface ChannelProjectDependencies {
  service: Pick<AgentService, "listAgents" | "sharedRoot" | "setChannelProject"> & {
    channels: { store: Pick<ChannelStore, "get"> };
  };
  userDataPath: string;
}

export function createChannelProject({ service, userDataPath }: ChannelProjectDependencies) {
  const oneAtATime = oneAtATimePerKey();

  function requireChannel(channelId: string): Channel {
    return service.channels.store.get(channelId);
  }

  async function state(channel: Channel): Promise<ChannelProjectState> {
    const project = channel.project;
    return { project: project ? { path: project.path, found: await isDirectory(project.path) } : null };
  }

  async function agentRoots(agentIds: ReadonlySet<string> | null): Promise<string[]> {
    const workspaces = service
      .listAgents()
      .filter((agent) => agentIds === null || agentIds.has(agent.id))
      .map((agent) => agent.workspacePath);
    return Promise.all([service.sharedRoot, ...workspaces].map(realFolder));
  }

  function memberRoots(channel: Channel): Promise<string[]> {
    return agentRoots(new Set(channel.members.map((member) => member.agentId)));
  }

  async function inspect(picked: string): Promise<ProjectDirectoryPick> {
    if (!(await isDirectory(picked))) return { outcome: "refused", path: picked, refusal: "missing" };
    const path = await realFolder(picked);
    if (await isProtectedFolder(path, await agentRoots(null), service.sharedRoot, userDataPath))
      return { outcome: "refused", path, refusal: "protected" };
    return { outcome: "picked", path, name: basename(path) };
  }

  async function setNow(channelId: string, picked: string): Promise<ChannelProjectChange> {
    const channel = requireChannel(channelId);
    if (!(await isDirectory(picked)))
      return { outcome: "refused", path: picked, refusal: "missing", state: await state(channel) };
    const path = await realFolder(picked);
    if (await isProtectedFolder(path, await memberRoots(channel), service.sharedRoot, userDataPath))
      return { outcome: "refused", path, refusal: "protected", state: await state(channel) };
    const saved = await runCauseEffect(service.setChannelProject(channelId, { path }));
    if (saved === "busy") return { outcome: "refused", path, refusal: "busy", state: await state(channel) };
    return { outcome: "set", path, state: await state(requireChannel(channelId)) };
  }

  async function clearNow(channelId: string): Promise<ChannelProjectChange> {
    const channel = requireChannel(channelId);
    if (!channel.project) return { outcome: "cleared", state: await state(channel) };
    const saved = await runCauseEffect(service.setChannelProject(channelId, null));
    if (saved === "busy")
      return { outcome: "refused", path: channel.project.path, refusal: "busy", state: await state(channel) };
    return { outcome: "cleared", state: await state(requireChannel(channelId)) };
  }

  return {
    requireChannel,
    read: (channelId: string) => state(requireChannel(channelId)),
    inspect,
    set: (channelId: string, picked: string) => oneAtATime(channelId, () => setNow(channelId, picked)),
    clear: (channelId: string) => oneAtATime(channelId, () => clearNow(channelId)),
  };
}

export type ChannelProjectSettings = ReturnType<typeof createChannelProject>;
