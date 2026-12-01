import { ProjectsPage } from "@openbot/ui/features/projects/ProjectsPage";
import { createMemo } from "solid-js";
import { useAgents } from "../agents/agents-context";
import { useChannels } from "../channels/channels-context";
import { useUsage } from "../usage/usage-context";
import { createPageHeaderFrame } from "../window/page-header-frame";
import { projectsCreatable } from "./projects-access";

export function ProjectsPanel() {
  const channels = useChannels();
  const { agentList } = useAgents();
  const usage = useUsage();
  const headerFrame = createPageHeaderFrame();
  const projects = createMemo(() =>
    channels.state.channels
      .filter((channel) => !channel.archived && channel.project !== undefined)
      .toSorted((first, second) => first.name.localeCompare(second.name)),
  );
  return (
    <ProjectsPage
      projects={projects()}
      agents={agentList()}
      loading={!channels.state.listed}
      frame={headerFrame()}
      onBack={usage.closeUsage}
      onOpenProject={(channelId) => void channels.open(channelId)}
      onCreateProject={projectsCreatable(channels) ? channels.createProject : undefined}
    />
  );
}
