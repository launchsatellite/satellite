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
  claude: [
    "ANTHROPIC_API_KEY",
    "ANTHROPIC_AUTH_TOKEN",
    "CLAUDE_CODE_OAUTH_TOKEN",
    "CLAUDE_CODE_USE_BEDROCK",
    "CLAUDE_CODE_USE_VERTEX",
    "CLAUDE_CODE_USE_FOUNDRY",
  ],
  codex: ["OPENAI_API_KEY", "CODEX_API_KEY"],
  gh: ["GH_TOKEN", "GITHUB_TOKEN", "GH_ENTERPRISE_TOKEN", "GITHUB_ENTERPRISE_TOKEN"],
};

export const ghTooOldToSignIn =
  "This profile's GitHub needs gh 2.75 or newer. Update gh, then sign in again.";
export const setupGithubStale =
  "Your setup's GitHub sign-in needs a refresh first. Run gh auth login once in a terminal, then sign in here again.";
export const setupGitUsesGhSignedOut =
  "Your setup's git signs in to GitHub through gh, but your setup's gh isn't signed in. Run gh auth login once in a terminal, then sign in here again.";
export const ghTooOldToStart =
  "This profile's GitHub needs gh 2.75 or newer. Update gh, then start again.";

export const ghSignedOutToStart =
  "This profile isn't signed in to GitHub yet. Sign in from Settings, Profiles, then start again.";

export const ghMissingToStart =
  "This profile's GitHub needs gh 2.75 or newer. Install gh, then start again.";

export const commitVariables: readonly string[] = [
  "GIT_AUTHOR_NAME",
  "GIT_AUTHOR_EMAIL",
  "GIT_COMMITTER_NAME",
  "GIT_COMMITTER_EMAIL",
];
