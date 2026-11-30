import { INPUT_LIMITS } from "./input-limits";
import { isBoundedString, isIdentifier } from "./ipc-bounded-values";
import { type DynamicRecord, isBoolean, isDynamicRecord, isOneOf } from "./runtime-values";

export interface ChannelProject {
  path: string;
}

export const CHANNEL_PROJECT_REFUSALS = ["protected", "missing", "busy"] as const;
export type ChannelProjectRefusal = (typeof CHANNEL_PROJECT_REFUSALS)[number];

export interface ChannelProjectState {
  project: (ChannelProject & { found: boolean }) | null;
}

export type ChannelProjectChange =
  | { outcome: "cancelled"; state: ChannelProjectState }
  | { outcome: "set"; path: string; state: ChannelProjectState }
  | { outcome: "cleared"; state: ChannelProjectState }
  | { outcome: "refused"; path: string; refusal: ChannelProjectRefusal; state: ChannelProjectState };

export interface ChannelProjectInput {
  channelId: string;
  path: string;
}

export type ProjectDirectoryPick =
  | { outcome: "cancelled" }
  | { outcome: "picked"; path: string; name: string }
  | { outcome: "refused"; path: string; refusal: ChannelProjectRefusal };

export function isChannelProject(value: unknown): value is ChannelProject {
  return isDynamicRecord(value) && isBoundedString(value.path, INPUT_LIMITS.path) && value.path.length > 0;
}

function isFoundChannelProject(value: unknown): value is ChannelProject & { found: boolean } {
  return isDynamicRecord(value) && isBoolean(value.found) && isChannelProject(value);
}

export function isChannelProjectState(value: unknown): value is ChannelProjectState {
  return isDynamicRecord(value) && (value.project === null || isFoundChannelProject(value.project));
}

export function isChannelProjectChange(value: DynamicRecord): value is ChannelProjectChange & DynamicRecord {
  if (!isChannelProjectState(value.state)) return false;
  if (value.outcome === "cancelled" || value.outcome === "cleared") return true;
  if (!isBoundedString(value.path, INPUT_LIMITS.path)) return false;
  if (value.outcome === "set") return true;
  return value.outcome === "refused" && isOneOf(CHANNEL_PROJECT_REFUSALS, value.refusal);
}

export function decodeChannelProjectStateFromMain(value: unknown): ChannelProjectState {
  if (!isChannelProjectState(value)) throw new Error("Invalid channel project.");
  return {
    project: value.project === null ? null : { path: value.project.path, found: value.project.found },
  };
}

export function decodeChannelProjectChangeFromMain(value: unknown): ChannelProjectChange {
  if (!isDynamicRecord(value) || !isChannelProjectChange(value)) throw new Error("Invalid channel project change.");
  return value;
}

export function decodeProjectDirectoryPickFromMain(value: unknown): ProjectDirectoryPick {
  if (!isDynamicRecord(value)) throw new Error("Invalid project directory.");
  if (value.outcome === "cancelled") return { outcome: "cancelled" };
  if (!isBoundedString(value.path, INPUT_LIMITS.path) || value.path.length === 0)
    throw new Error("Invalid project directory.");
  if (value.outcome === "picked" && isBoundedString(value.name, INPUT_LIMITS.path))
    return { outcome: "picked", path: value.path, name: value.name };
  if (value.outcome === "refused" && isOneOf(CHANNEL_PROJECT_REFUSALS, value.refusal))
    return { outcome: "refused", path: value.path, refusal: value.refusal };
  throw new Error("Invalid project directory.");
}

export function parseChannelProjectInput(value: unknown): ChannelProjectInput {
  if (
    !isDynamicRecord(value) ||
    !isIdentifier(value.channelId) ||
    !isBoundedString(value.path, INPUT_LIMITS.path) ||
    value.path.length === 0
  )
    throw new Error("Invalid channel project input.");
  return { channelId: value.channelId, path: value.path };
}
