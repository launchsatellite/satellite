import type { AgentId, InstallFix } from "../../shared/bridge-contract.ts";
import type { Tool } from "./tools.ts";

const claudeScript: InstallFix = {
  kind: "command",
  text: "curl -fsSL https://claude.ai/install.sh | bash",
};
const codexScript: InstallFix = {
  kind: "command",
  text: "curl -fsSL https://chatgpt.com/codex/install.sh | sh",
};
const grokScript: InstallFix = {
  kind: "command",
  text: "curl -fsSL https://x.ai/cli/unified/install.sh | bash",
};
const vercelScript: InstallFix = {
  kind: "command",
  text: "curl -fsSL https://vercel.com/setup.sh | bash",
};
const macos: Record<Tool, InstallFix> = {
  git: { kind: "command", text: "xcode-select --install" },
  gh: { kind: "command", text: "brew install gh" },
  claude: claudeScript,
  codex: codexScript,
  grok: grokScript,
  vercel: vercelScript,
};
const windows: Record<Tool, InstallFix> = {
  git: { kind: "command", text: "winget install --id Git.Git -e --source winget" },
  gh: { kind: "command", text: "winget install --id GitHub.cli --source winget" },
  claude: { kind: "command", text: "winget install Anthropic.ClaudeCode" },
  codex: {
    kind: "command",
    text: 'powershell -ExecutionPolicy ByPass -c "irm https://chatgpt.com/codex/install.ps1 | iex"',
  },
  grok: {
    kind: "command",
    text: 'powershell -ExecutionPolicy ByPass -c "irm https://x.ai/cli/unified/install.ps1 | iex"',
  },
  vercel: { kind: "command", text: "npm install -g vercel@latest" },
};
const linux: Record<Tool, InstallFix> = {
  git: { kind: "address", text: "https://git-scm.com/install/linux" },
  gh: { kind: "address", text: "https://github.com/cli/cli/blob/trunk/docs/install_linux.md" },
  claude: claudeScript,
  codex: codexScript,
  grok: grokScript,
  vercel: vercelScript,
};

export function cloudInstallCommand(agent: AgentId): string {
  return linux[agent].text;
}

export function installCommand(tool: Tool): InstallFix {
  if (process.platform === "darwin") return macos[tool];
  if (process.platform === "win32") return windows[tool];
  return linux[tool];
}
