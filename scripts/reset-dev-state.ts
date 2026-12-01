import { lstat, rm } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, parse, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createOpenBotLogger, toLogValue } from "@openbot/logging";
import { isMissingFileError } from "../src/backend/file-errors";
import {
  type DevelopmentProfile,
  developmentInstanceIdForWorktree,
  developmentUserDataName,
  readDevelopmentInstanceId,
} from "../src/main/development-profile";
import { resolveDevelopmentAppDataRoot } from "./development-state-paths";
import { readScriptArguments } from "./script-arguments";
import { cleanupSeedOwnedTransfers, isDevelopmentProfileActive } from "./seed-dev-state";

export { resolveDevelopmentAppDataRoot } from "./development-state-paths";

const logger = createOpenBotLogger("reset-dev-state");

const developmentProfiles = ["app", "test-client"] as const satisfies readonly DevelopmentProfile[];
const legacyDevelopmentStateNames = ["OpenBot Dev Host"] as const;

const USAGE = [
  "Usage: bun run dev:reset",
  "",
  "Deletes this checkout's app and test-client profiles, the shared app and test-client",
  "development profiles, and the legacy host profile. It refuses while a dev app has one of",
  "them open. It takes no options.",
].join("\n");

function checkoutInstanceId(environment: NodeJS.ProcessEnv = process.env): string {
  const projectRoot = dirname(dirname(fileURLToPath(import.meta.url)));
  return (
    readDevelopmentInstanceId(environment.OPENBOT_DEV_INSTANCE_ID) ?? developmentInstanceIdForWorktree(projectRoot)
  );
}

export function developmentStatePaths(appDataRoot: string, instanceId: string | null = null): string[] {
  const safeRoot = resolve(appDataRoot);
  if (safeRoot === parse(safeRoot).root) {
    throw new Error("The application data root cannot be a filesystem root.");
  }

  return [
    ...(instanceId ? developmentProfiles.map((profile) => developmentUserDataName(profile, instanceId)) : []),
    ...developmentProfiles.map((profile) => developmentUserDataName(profile)),
    ...legacyDevelopmentStateNames,
  ].map((name) => {
    const target = resolve(safeRoot, name);
    if (dirname(target) !== safeRoot) {
      throw new Error(`Unsafe OpenBot dev state path: ${target}`);
    }
    return target;
  });
}

export async function resetDevelopmentState(
  appDataRoot: string,
  homeDirectory = homedir(),
  beforeDelete: (statePath: string) => void = () => {},
  instanceId: string | null = null,
): Promise<string[]> {
  const existingPaths: string[] = [];
  for (const statePath of developmentStatePaths(appDataRoot, instanceId)) {
    try {
      await lstat(statePath);
    } catch (error) {
      if (isMissingFileError(error)) {
        continue;
      }
      throw error;
    }
    existingPaths.push(statePath);
  }

  for (const statePath of existingPaths) {
    if (await isDevelopmentProfileActive(statePath)) {
      throw new Error(`Quit the OpenBot dev app before you reset its state. ${statePath} is open.`);
    }
  }

  for (const statePath of existingPaths) {
    beforeDelete(statePath);
    await cleanupSeedOwnedTransfers(statePath, homeDirectory);
    await rm(statePath, { force: true, maxRetries: 3, recursive: true, retryDelay: 100 });
  }

  return existingPaths;
}

async function main(): Promise<void> {
  if (readScriptArguments({ usage: USAGE, options: {} }) === null) return;
  const appDataRoot = resolveDevelopmentAppDataRoot();
  const deletedPaths = await resetDevelopmentState(
    appDataRoot,
    homedir(),
    (statePath) => {
      logger.info(`Deleting ${statePath}`);
    },
    checkoutInstanceId(),
  );

  if (deletedPaths.length === 0) {
    logger.info("No OpenBot development state was found.");
  } else {
    logger.info("OpenBot development state reset.");
  }

  logger.info("Seed-owned transfer files were removed. Other shared files were not changed.");
  logger.info("Agent workspaces in ~/OpenBot, ~/.codex, and ~/.claude were not changed.");
  logger.info("Downloaded provider CLIs were not changed.");
}

function isMainModule(): boolean {
  const entryPath = process.argv[1];
  return entryPath !== undefined && import.meta.url === pathToFileURL(resolve(entryPath)).href;
}

if (isMainModule()) {
  main().catch((error: unknown) => {
    logger.error(toLogValue(error));
    process.exitCode = 1;
  });
}
