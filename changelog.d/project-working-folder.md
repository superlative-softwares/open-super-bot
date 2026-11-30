### Added

- A channel can have a project directory, usually a git repository: open the channel settings and choose it under Project directory. The members of the channel then do the channel's work in that directory, and Claude Code and Codex read its own instruction files (`CLAUDE.md`, `AGENTS.md`) and skills there. Each agent keeps its own instructions, and its own chat stays in its own folder. You can change the directory only while no member is working in the channel. This is on the computer that runs the agents only, for now.
