import type { AgentSummary } from "@openbot/contracts/ipc";

let projectDirectoryOf: (threadId: string) => string | null = () => null;

export function setProjectDirectorySource(source: (threadId: string) => string | null): void {
  projectDirectoryOf = source;
}

export function projectDirectoryOfThread(threadId: string | null | undefined): string | null {
  return threadId ? projectDirectoryOf(threadId) : null;
}

export function threadWorkingDirectory(
  agent: Pick<AgentSummary, "workspacePath">,
  threadId: string | null | undefined,
): string {
  return projectDirectoryOfThread(threadId) ?? agent.workspacePath;
}
