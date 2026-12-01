import type { Channel, ChannelMessage } from "@openbot/contracts/ipc";
import type { Meta, StoryObj } from "storybook-solidjs-vite";
import { App } from "../src/App";
import type { MockChannelSeed } from "../src/preview/mock-channels";
import { OpenBotPlayground } from "../src/preview/OpenBotPlayground";

const meta = {
  title: "Projects",
  component: App,
  parameters: {
    layout: "fullscreen",
  },
} satisfies Meta<typeof App>;

export default meta;
type Story = StoryObj<typeof meta>;

const createdAt = "2026-11-30T14:00:00.000Z";

function projectChannel(id: string, name: string, path: string | null, agentIds: readonly string[]): Channel {
  return {
    id,
    name,
    title: "",
    instructions: "",
    members: agentIds.map((agentId) => ({ agentId })),
    leadAgentId: agentIds[0] ?? null,
    archived: false,
    revision: 1,
    createdAt,
    ...(path === null ? {} : { project: { path } }),
  };
}

function agentMessage(channelId: string, agentId: string, agentName: string, text: string, at: string): ChannelMessage {
  const id = `${channelId}-1`;
  return {
    id,
    channelId,
    sequence: 1,
    author: { kind: "agent", id: agentId, name: agentName },
    taskId: null,
    superseded: false,
    message: { id, author: "assistant", itemType: "final_answer", text, createdAt: at, status: "completed" },
  };
}

const PROJECT_SEEDS: MockChannelSeed[] = [
  {
    channel: projectChannel("project-store-api", "Store API", "/mock/Projects/store-api", ["chief", "research"]),
    messages: [
      agentMessage(
        "project-store-api",
        "research",
        "Research",
        "The checkout tests pass on the new branch.",
        "2026-11-30T18:40:00.000Z",
      ),
    ],
  },
  {
    channel: projectChannel("project-mobile-app", "Mobile app", "/mock/Projects/mobile-app", ["sales", "chief"]),
    messages: [],
  },
  {
    channel: projectChannel("project-docs-site", "Docs site", "/mock/Projects/docs-site", ["research"]),
    messages: [],
  },
  {
    channel: projectChannel("channel-weekly-sync", "Weekly sync", null, ["chief", "sales"]),
    messages: [],
  },
];

export const WithProjects: Story = {
  render: () => <OpenBotPlayground options={{ channels: PROJECT_SEEDS }} />,
};

export const NoProjects: Story = {
  render: () => <OpenBotPlayground />,
};
