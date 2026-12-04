export const profileLimits = {
  profiles: 10,
  nameChars: 40,
  folderChars: 4096,
} as const;

export const profileTools = ["claude", "codex"] as const;
export type ProfileTool = (typeof profileTools)[number];

export const signInVariables: Readonly<Record<ProfileTool, readonly string[]>> = {
  claude: [
    "ANTHROPIC_API_KEY",
    "ANTHROPIC_AUTH_TOKEN",
    "CLAUDE_CODE_OAUTH_TOKEN",
    "CLAUDE_CODE_USE_BEDROCK",
    "CLAUDE_CODE_USE_VERTEX",
    "CLAUDE_CODE_USE_FOUNDRY",
  ],
  codex: ["OPENAI_API_KEY", "CODEX_API_KEY"],
};
