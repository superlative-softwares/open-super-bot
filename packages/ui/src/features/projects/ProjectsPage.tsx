import type { ChannelSummary } from "@openbot/contracts/ipc";
import {
  Badge,
  Button,
  FolderGit2,
  Heading,
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemMedia,
  ItemTitle,
  Plus,
  Spinner,
  Text,
} from "@openbot/ui";
import { For, Match, Show, Switch } from "solid-js";
import type { ComposerAgent } from "../../data";
import { useText } from "../../text";
import { ChannelAvatar } from "../channels/ChannelAvatar";
import { sidebarMessageTime } from "../sidebar/sidebar-filtering";
import { PageHeader, type PageHeaderFrame } from "../window/PageHeader";

export interface ProjectsPageProps {
  projects: readonly ChannelSummary[];
  agents: readonly ComposerAgent[];
  loading: boolean;
  frame?: PageHeaderFrame | undefined;
  onBack: () => void;
  onOpenProject: (channelId: string) => void;
  onCreateProject?: (() => void) | undefined;
}

function ProjectRow(props: {
  project: ChannelSummary;
  agents: readonly ComposerAgent[];
  onOpen: (channelId: string) => void;
}) {
  const { t, format } = useText();
  const memberNames = () =>
    props.project.members.flatMap((member) => {
      const agent = props.agents.find((candidate) => candidate.id === member.agentId);
      return agent ? [agent.name] : [];
    });
  const team = () => (memberNames().length > 0 ? format.list(memberNames()) : t("channel.projects.noAgents"));
  const lastActivity = () => sidebarMessageTime(props.project.lastMessage?.at ?? props.project.createdAt, format);
  return (
    <Item class="projects-row" role="listitem">
      <ItemMedia>
        <ChannelAvatar
          members={props.project.members}
          agents={props.agents}
          layout="cluster"
          icon={props.project.icon}
          imageUrl={props.project.imageUrl}
        />
      </ItemMedia>
      <ItemContent>
        <ItemTitle>{props.project.name}</ItemTitle>
        <ItemDescription class="projects-row-path" title={props.project.project?.path}>
          {props.project.project?.path}
        </ItemDescription>
        <ItemDescription>{team()}</ItemDescription>
      </ItemContent>
      <ItemActions class="projects-row-actions">
        <Show when={props.project.activeTasks > 0}>
          <Badge variant="info-light">{t("channel.projects.working", { count: props.project.activeTasks })}</Badge>
        </Show>
        <Text variant="caption" tone="muted">
          {lastActivity()}
        </Text>
        <Button
          variant="outline"
          size="sm"
          aria-label={t("channel.projects.openLabel", { name: props.project.name })}
          onClick={() => props.onOpen(props.project.id)}
        >
          {t("channel.projects.open")}
        </Button>
      </ItemActions>
    </Item>
  );
}

function NewProjectButton(props: { onCreate: () => void; variant: "default" | "outline" }) {
  const { t } = useText();
  return (
    <Button variant={props.variant} size="sm" onClick={() => props.onCreate()}>
      <Plus aria-hidden="true" />
      {t("channel.projects.new")}
    </Button>
  );
}

export function ProjectsPage(props: ProjectsPageProps) {
  const { t } = useText();
  return (
    <section class="projects-page" aria-label={t("channel.projects.title")}>
      <PageHeader
        class="projects-page-header"
        title={t("channel.projects.title")}
        frame={props.frame}
        onBack={props.onBack}
      >
        <Show when={props.projects.length > 0 ? props.onCreateProject : undefined}>
          {(create) => <NewProjectButton onCreate={create()} variant="outline" />}
        </Show>
      </PageHeader>
      <div class="projects-page-body">
        <Switch>
          <Match when={props.projects.length > 0}>
            <ItemGroup class="projects-list" role="list" aria-label={t("channel.projects.title")}>
              <For each={props.projects}>
                {(project) => <ProjectRow project={project} agents={props.agents} onOpen={props.onOpenProject} />}
              </For>
            </ItemGroup>
          </Match>
          <Match when={props.loading}>
            <div class="projects-page-loading">
              <Spinner size="sm" />
              <Text tone="muted">{t("channel.projects.loading")}</Text>
            </div>
          </Match>
          <Match when>
            <div class="projects-empty">
              <FolderGit2 class="projects-empty-icon" aria-hidden="true" />
              <Heading as="h3" size="sm">
                {t("channel.projects.emptyTitle")}
              </Heading>
              <Text as="p" tone="muted" class="projects-empty-description">
                {t("channel.projects.emptyDescription")}
              </Text>
              <Show when={props.onCreateProject}>
                {(create) => <NewProjectButton onCreate={create()} variant="default" />}
              </Show>
            </div>
          </Match>
        </Switch>
      </div>
    </section>
  );
}
