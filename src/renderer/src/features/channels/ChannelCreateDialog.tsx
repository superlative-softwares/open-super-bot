import { agentFolderName, type ChannelDraft } from "@openbot/contracts/ipc";
import {
  Alert,
  AlertDescription,
  Button,
  Checkbox,
  Dialog,
  ErrorReference,
  Field,
  FolderOpen,
  IconButton,
  Input,
  Search,
  toast,
  UsersRound,
  X,
} from "@openbot/ui";
import { createScrollFades } from "@openbot/ui/components/createScrollFades";
import { ChannelMemberRow } from "@openbot/ui/features/channels/ChannelMemberRow";
import { useText } from "@openbot/ui/text";
import { createEffect, createSignal, createStore, For, onSettled, Show, snapshot, untrack } from "solid-js";
import { useChannels } from "./channels-context";
import { emptyChannelDraft, matchesAgentSearch, toggleChannelMember } from "./channels-draft";

export function ChannelCreateDialog() {
  const channels = useChannels();
  const { t, sourceText, errorMessage } = useText();
  const agentList = channels.agents;
  const channelId = crypto.randomUUID();
  const project = untrack(() => channels.state.createKind === "project");
  const [draft, setDraft] = createStore<ChannelDraft>(emptyChannelDraft());
  const [directory, setDirectory] = createStore<{ path: string | null; name: string; picking: boolean }>({
    path: null,
    name: "",
    picking: false,
  });
  async function chooseDirectory(): Promise<void> {
    const pick = channels.port().agent.pickProjectDirectory;
    if (!pick || directory.picking) return;
    setDirectory((state) => {
      state.picking = true;
    });
    try {
      const picked = await pick();
      if (picked.outcome === "refused") {
        const folder = agentFolderName(picked.path);
        toast.error(
          picked.refusal === "protected"
            ? t("agentSettings.folders.protected", { folder })
            : t("agentSettings.folders.missing", { folder }),
        );
        return;
      }
      if (picked.outcome !== "picked") return;
      const previousName = directory.name;
      setDraft((state) => {
        if (!state.name.trim() || state.name === previousName) state.name = picked.name;
      });
      setDirectory((state) => {
        state.path = picked.path;
        state.name = picked.name;
      });
    } catch (error) {
      toast.error(errorMessage(error, t("channel.create.directoryFailed")));
    } finally {
      setDirectory((state) => {
        state.picking = false;
      });
    }
  }
  async function submit(): Promise<void> {
    const path = directory.path;
    const name = draft.name.trim();
    const created = await channels.command({
      type: "save",
      operationId: crypto.randomUUID(),
      channelId,
      draft: snapshot(draft),
    });
    if (!created || !project || !path) return;
    const saved = await channels
      .port()
      .agent.setChannelProject?.({ channelId, path })
      .then(
        (change) => change.outcome === "set",
        () => false,
      );
    if (!saved) toast.error(t("channel.create.projectFailed", { name }));
  }
  const [view, setView] = createStore({ search: "" });
  const filtered = () => agentList().filter((agent) => matchesAgentSearch(agent, view.search));
  let listBody: HTMLDivElement | undefined;
  const [listHeight, setListHeight] = createSignal<string>();
  const listFades = createScrollFades();
  onSettled(() => listFades.stop);
  createEffect(
    () => filtered(),
    () => {
      const height = listBody?.getBoundingClientRect().height;
      if (height) setListHeight(`${height}px`);
      listFades.remeasure();
    },
  );
  const toggle = (agentId: string, checked: boolean) =>
    setDraft((state) => {
      toggleChannelMember(state, agentId, checked);
    });
  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open) channels.closeEditor();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay class="channel-dialog-backdrop">
          <Dialog.Content class="channel-create-dialog">
            <header class="channel-dialog-header">
              <Dialog.Title>{project ? t("sidebar.new.project") : t("sidebar.new.channel")}</Dialog.Title>
              <IconButton
                label={project ? t("channel.create.closeProject") : t("channel.create.close")}
                variant="ghost"
                onClick={channels.closeEditor}
              >
                <X />
              </IconButton>
            </header>
            <form
              class="channel-create-form"
              onSubmit={(event) => {
                event.preventDefault();
                void submit();
              }}
            >
              <Show when={channels.state.error}>
                {(message) => (
                  <Alert tone="danger" role="alert">
                    <AlertDescription>
                      {sourceText(message())}
                      <ErrorReference reference={channels.state.errorReference} />
                    </AlertDescription>
                  </Alert>
                )}
              </Show>
              <Show when={project}>
                <Field
                  label={t("channel.create.directory")}
                  htmlFor="channel-create-directory"
                  description={directory.path ?? t("channel.create.projectDescription")}
                >
                  <Button
                    id="channel-create-directory"
                    type="button"
                    variant="secondary"
                    fullWidth
                    disabled={directory.picking}
                    onClick={() => void chooseDirectory()}
                  >
                    <FolderOpen aria-hidden="true" />
                    {directory.path ? agentFolderName(directory.path) : t("channel.settings.project.choose")}
                  </Button>
                </Field>
              </Show>
              <Field label={t("channel.form.name")}>
                <Input
                  size="lg"
                  placeholder={t("channel.form.namePlaceholder")}
                  required
                  value={draft.name}
                  onValueChange={(name) =>
                    setDraft((state) => {
                      state.name = name;
                    })
                  }
                />
              </Field>
              <fieldset class="channel-picker">
                <legend>{t("channel.create.addAgents")}</legend>
                <label class="search-field channel-member-search">
                  <span class="sr-only">{t("channel.create.searchAgents")}</span>
                  <Search class="channel-search-icon" aria-hidden="true" />
                  <Input
                    type="search"
                    aria-label={t("channel.create.searchAgents")}
                    placeholder={t("channel.create.searchAgents")}
                    value={view.search}
                    onValueChange={(search) =>
                      setView((state) => {
                        state.search = search;
                      })
                    }
                  />
                </label>
                <div
                  ref={listFades.bind}
                  class={["channel-picker-list t-resize", listFades.classes()]}
                  style={{ height: listHeight() }}
                  onScroll={listFades.measure}
                >
                  <div ref={listBody} class="channel-picker-body">
                    <For each={filtered()}>
                      {(agent) => (
                        <label class="channel-picker-entry" for={`channel-member-${agent.id}`}>
                          <ChannelMemberRow
                            agent={agent}
                            fallbackName={agent.name}
                            description={agent.description}
                            leading={
                              <Checkbox
                                id={`channel-member-${agent.id}`}
                                checked={draft.members.some((member) => member.agentId === agent.id)}
                                onChange={(event) => toggle(agent.id, event.currentTarget.checked)}
                              />
                            }
                          />
                        </label>
                      )}
                    </For>
                    <Show when={!filtered().length}>
                      <div class="channel-picker-empty">
                        <Show when={!agentList().length}>
                          <UsersRound aria-hidden="true" />
                        </Show>
                        <p>{agentList().length ? t("channel.create.noMatches") : t("sidebar.empty.noAgents")}</p>
                        <Show when={!agentList().length}>
                          <span>{t("channel.create.noAgentsHint")}</span>
                        </Show>
                      </div>
                    </Show>
                  </div>
                </div>
              </fieldset>
              <footer class="channel-editor-footer">
                <Button
                  type="submit"
                  disabled={
                    channels.state.pending ||
                    directory.picking ||
                    !draft.name.trim() ||
                    !draft.members.length ||
                    (project && !directory.path)
                  }
                >
                  {t("common.create")}
                </Button>
              </footer>
            </form>
          </Dialog.Content>
        </Dialog.Overlay>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
