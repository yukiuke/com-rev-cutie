export const PROJECT_TYPES = ["decomp", "recomp", "port", "mod", "plugin"] as const;
export const TARGET_OS = ["windows", "linux_steamos", "macos", "android", "other"] as const;
export const CPU_ARCH = ["x86_64", "arm64", "other"] as const;

export const REPO_HOSTS = ["github.com", "gitlab.com", "codeberg.org"] as const;
export const EVIDENCE_HOSTS = [
  "www.virustotal.com",
  "virustotal.com",
  "www.hybrid-analysis.com",
  "any.run",
] as const;

export const REVIEW_TAGS = [
  "60fps",
  "zero_input_lag",
  "rollback_netcode",
  "widescreen",
  "frame_accurate",
  "training_mode",
  "controller_support",
  "high_res",
  "easy_setup",
  "stable",
  "audio_issues",
  "crashes",
] as const;

export const SECURITY_BEHAVIORS = [
  "unauthorized_network",
  "file_dropper",
  "obfuscated_binary",
  "credential_access",
  "persistence",
  "other",
] as const;

export const OS_LABELS: Record<(typeof TARGET_OS)[number], string> = {
  windows: "Windows",
  linux_steamos: "Linux / SteamOS",
  macos: "macOS",
  android: "Android",
  other: "Other",
};

export const OS_SHORT: Record<(typeof TARGET_OS)[number], string> = {
  windows: "Win",
  linux_steamos: "SteamOS",
  macos: "macOS",
  android: "Android",
  other: "Other",
};

export const TAG_LABELS: Record<(typeof REVIEW_TAGS)[number], string> = {
  "60fps": "60 FPS",
  zero_input_lag: "Zero Input Lag",
  rollback_netcode: "Rollback",
  widescreen: "Widescreen",
  frame_accurate: "Frame Accurate",
  training_mode: "Training Mode",
  controller_support: "Controller",
  high_res: "High-Res",
  easy_setup: "Easy Setup",
  stable: "Stable",
  audio_issues: "Audio Issues",
  crashes: "Crashes",
};

export const TYPE_LABELS: Record<(typeof PROJECT_TYPES)[number], string> = {
  decomp: "Decomp",
  recomp: "Recomp",
  port: "Port",
  mod: "Mod",
  plugin: "Plugin",
};

export const RECALCULATE_QUEUE = "scores";
export const TELEMETRY_QUEUE = "telemetry";
