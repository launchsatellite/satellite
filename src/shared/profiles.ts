export const profileLimits = {
  profiles: 10,
  nameChars: 40,
  commitNameChars: 100,
  emailChars: 254,
  folderChars: 4096,
} as const;

export const profileTools = ["claude", "codex", "gh"] as const;
export type ProfileTool = (typeof profileTools)[number];

export const signInVariables: Readonly<Record<ProfileTool, readonly string[]>> = {
  claude: ["ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "CLAUDE_CODE_OAUTH_TOKEN"],
  codex: ["OPENAI_API_KEY", "CODEX_API_KEY"],
  gh: ["GH_TOKEN", "GITHUB_TOKEN", "GH_ENTERPRISE_TOKEN"],
};

export const commitVariables: readonly string[] = [
  "GIT_AUTHOR_NAME",
  "GIT_AUTHOR_EMAIL",
  "GIT_COMMITTER_NAME",
  "GIT_COMMITTER_EMAIL",
];
