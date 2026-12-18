// Public metadata shared by the picker and the API. Credentials stay in the API.
export const claude = "claude-sonnet-5-5";
export const lightning = "nvidia/nemotron-3.5-lightning-30b-a3b";
export const bolt = "nvidia/nemotron-3.5-bolt-e4b";
export const secretPattern =
  /\b(password|passcode|api[ _-]?key|access token|secret key)\b|(?:sk-ant-|nvapi-)[\w-]{8,}/i;
export const modelInfo = {
  [claude]: { label: "Claude Sonnet 5.5", provider: "Anthropic" },
  [lightning]: { label: "NVIDIA · Lightning", provider: "NVIDIA" },
  [bolt]: { label: "NVIDIA · Bolt", provider: "NVIDIA" },
};
