import type { ServerSummary } from "@openbot/contracts/ipc";
import type { ChannelsController } from "../channels/channels-controller";

export function projectsPageShown(
  channels: ChannelsController,
  server: Pick<ServerSummary, "kind"> | undefined,
): boolean {
  return server?.kind === "local" && channels.supported();
}

export function projectsCreatable(channels: ChannelsController): boolean {
  const { pickProjectDirectory, setChannelProject } = channels.port().agent;
  return (
    channels.supported() &&
    channels.foldersMode() === "local" &&
    pickProjectDirectory !== undefined &&
    setChannelProject !== undefined
  );
}
