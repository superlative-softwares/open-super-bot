import { type ProjectDirectoryPick, parseChannelProjectInput } from "@openbot/contracts/ipc";
import type { AppTranslate } from "@openbot/i18n";
import type { BrowserWindow } from "electron";
import type { ChannelProjectSettings } from "../channel-project";
import { pickFolder } from "../folder-dialog";
import { parseChannelId } from "./agent-inputs";
import { handler, type IpcGroupHandlers, payloadHandler } from "./define-ipc-group";

export interface ChannelProjectIpcDependencies {
  project: ChannelProjectSettings;
  getMainWindow: () => BrowserWindow | null;
  translate: AppTranslate;
}

export function channelProjectIpcHandlers({
  project,
  getMainWindow,
  translate,
}: ChannelProjectIpcDependencies): Pick<IpcGroupHandlers, "channelProject"> {
  return {
    channelProject: {
      readChannelProject: payloadHandler(parseChannelId, (channelId) => project.read(channelId)),
      chooseChannelProject: payloadHandler(parseChannelId, async (channelId) => {
        const channel = project.requireChannel(channelId);
        const picked = await pickFolder(getMainWindow(), {
          title: translate("dialog.chooseChannelProject", { channel: channel.name }),
          properties: ["openDirectory"],
        });
        if (picked === undefined) return { outcome: "cancelled", state: await project.read(channelId) };
        return project.set(channelId, picked);
      }),
      setChannelProject: payloadHandler(parseChannelProjectInput, ({ channelId, path }) =>
        project.set(channelId, path),
      ),
      clearChannelProject: payloadHandler(parseChannelId, (channelId) => project.clear(channelId)),
      pickProjectDirectory: handler(async (): Promise<ProjectDirectoryPick> => {
        const picked = await pickFolder(getMainWindow(), {
          title: translate("dialog.chooseProjectDirectory"),
          properties: ["openDirectory"],
        });
        if (picked === undefined) return { outcome: "cancelled" };
        return project.inspect(picked);
      }),
    },
  };
}
