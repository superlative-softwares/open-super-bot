import { agentFolderName, type ChannelProjectChange, type ChannelProjectState } from "@openbot/contracts/ipc";
import { Button, FolderOpen, toast } from "@openbot/ui";
import { SettingsLinkGroup, SettingsLinkRow } from "@openbot/ui/components/SettingsPanel";
import { createStore, Show } from "solid-js";
import { useText } from "../../text";
import { FolderRow } from "../conversation/AgentFolders";

export interface ChannelProjectCalls {
  read: (channelId: string) => Promise<ChannelProjectState>;
  choose: (channelId: string) => Promise<ChannelProjectChange>;
  clear: (channelId: string) => Promise<ChannelProjectChange>;
}

export interface ChannelProjectSource {
  channelId: string;
  channelName: string;
  calls: ChannelProjectCalls;
}

export function createChannelProject(source: () => ChannelProjectSource | undefined) {
  const { t, errorMessage } = useText();
  const [state, setState] = createStore<{ current: ChannelProjectState | null }>({ current: null });
  let request = 0;
  let shown: string | undefined;

  function setCurrent(channelId: string, current: ChannelProjectState): void {
    if (shown !== channelId) return;
    setState((next) => {
      next.current = current;
    });
  }

  function failed(error: unknown): void {
    toast.error(errorMessage(error, t("channel.settings.project.failed")));
  }

  function report(change: ChannelProjectChange, current: ChannelProjectSource): void {
    const { channelId, channelName: channel } = current;
    setCurrent(channelId, change.state);
    switch (change.outcome) {
      case "cancelled":
        return;
      case "set":
        toast.success(t("channel.settings.project.toastSet", { channel, folder: agentFolderName(change.path) }));
        return;
      case "cleared":
        toast(t("channel.settings.project.toastCleared", { channel }));
        return;
      case "refused": {
        const folder = agentFolderName(change.path);
        if (change.refusal === "busy") toast.error(t("channel.settings.project.busy", { channel }));
        else if (change.refusal === "protected") toast.error(t("agentSettings.folders.protected", { folder }));
        else toast.error(t("agentSettings.folders.missing", { folder }));
        return;
      }
    }
  }

  async function act(change: (current: ChannelProjectSource) => Promise<ChannelProjectChange>): Promise<void> {
    const current = source();
    if (!current) return;
    try {
      report(await change(current), current);
    } catch (error) {
      failed(error);
    }
  }

  return {
    state,
    load(current: ChannelProjectSource | undefined): void {
      const id = ++request;
      if (shown !== current?.channelId) {
        shown = current?.channelId;
        setState((next) => {
          next.current = null;
        });
      }
      if (!current) return;
      current.calls
        .read(current.channelId)
        .then((next) => {
          if (id === request) setCurrent(current.channelId, next);
        })
        .catch(failed);
    },
    choose: () => act(({ channelId, calls }) => calls.choose(channelId)),
    clear: () => act(({ channelId, calls }) => calls.clear(channelId)),
  };
}

export type ChannelProjectSettings = ReturnType<typeof createChannelProject>;

export function ChannelProjectRow(props: { project: ChannelProjectSettings; onOpen: () => void }) {
  const { t } = useText();
  const value = () => {
    const current = props.project.state.current;
    if (!current) return undefined;
    if (!current.project) return t("channel.settings.project.valueNone");
    if (!current.project.found) return t("channel.settings.project.valueMissing");
    return agentFolderName(current.project.path);
  };
  return <SettingsLinkRow label={t("channel.settings.project.title")} value={value()} onClick={props.onOpen} />;
}

export function ChannelProjectPage(props: { project: ChannelProjectSettings; channelName: string }) {
  const { t } = useText();
  return (
    <div class="agent-folders-page">
      <SettingsLinkGroup inset>
        <div class="agent-folders-access">
          <span class="settings-link-icon">
            <FolderOpen aria-hidden="true" />
          </span>
          <span class="agent-folders-access-text">
            {t("channel.settings.project.description", { channel: props.channelName })}
          </span>
        </div>
      </SettingsLinkGroup>
      <Show when={props.project.state.current}>
        {(current) => (
          <SettingsLinkGroup inset>
            <Show when={current().project}>
              {(project) => (
                <FolderRow
                  path={project().path}
                  missing={!project().found}
                  onRemove={() => void props.project.clear()}
                />
              )}
            </Show>
            <Button
              variant="ghost"
              type="button"
              class="settings-link agent-folders-add"
              onClick={() => void props.project.choose()}
            >
              <span class="settings-link-label">
                <span class="settings-link-icon">
                  <FolderOpen aria-hidden="true" />
                </span>
                {current().project ? t("channel.settings.project.change") : t("channel.settings.project.choose")}
              </span>
            </Button>
          </SettingsLinkGroup>
        )}
      </Show>
    </div>
  );
}
