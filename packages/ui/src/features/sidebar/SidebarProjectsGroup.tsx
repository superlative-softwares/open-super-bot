import { IconButton, Plus } from "@openbot/ui";
import { For, Show } from "solid-js";
import { useText } from "../../text";
import { SidebarChannelRow } from "./SidebarChannelRow";
import { useSidebarScope } from "./sidebar-scope";

export function SidebarProjectsGroup() {
  const { listFiltered, projectChannels, props } = useSidebarScope();
  const { t } = useText();
  const creatable = () => props.onCreateProject !== undefined && !listFiltered();
  return (
    <Show when={projectChannels().length > 0 || creatable()}>
      <section class="sidebar-chat-group sidebar-section sidebar-projects" aria-label={t("sidebar.projects.title")}>
        <header class="sidebar-projects-header">
          <h2 class="sidebar-section-name">{t("sidebar.projects.title")}</h2>
          <Show when={creatable()}>
            <IconButton
              label={t("sidebar.new.project")}
              variant="ghost"
              size="icon-xs"
              class="no-drag"
              onClick={() => props.onCreateProject?.()}
            >
              <Plus aria-hidden="true" />
            </IconButton>
          </Show>
        </header>
        <div class="sidebar-section-body">
          <For each={projectChannels()} fallback={<p class="sidebar-projects-empty">{t("sidebar.projects.empty")}</p>}>
            {(channel) => <SidebarChannelRow channel={channel} />}
          </For>
        </div>
      </section>
    </Show>
  );
}
