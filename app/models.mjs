// Public metadata shared by the picker and the API. Credentials stay in the API.
export const claude = "claude-sonnet-5-5";
export const claudeCLI = "claude-cli";
export const lightning = "nvidia/nemotron-3.5-lightning-30b-a3b";
export const bolt = "nvidia/nemotron-3.5-bolt-e4b";
export const superVL = "nvidia/nemotron-3.5-super-vl-120b-a12b";
export const nvidiaModels = [lightning, bolt, superVL];
// Models that read the screen and operate the workspace one action at a time.
export const agentModels = [...nvidiaModels, claudeCLI];
export const secretPattern =
  /\b(password|passcode|api[ _-]?key|access token|secret key)\b|(?:sk-ant-|nvapi-|ccx_)[\w-]{8,}/i;

// Match the whole message. A greeting followed by a request still needs tools.
export function socialReply(message) {
  const text = message
    .normalize("NFKC")
    .toLowerCase()
    .replace(
      /[\p{P}\p{Extended_Pictographic}\p{Emoji_Modifier}\uFE0F\s]+/gu,
      " ",
    )
    .trim();
  if (
    /^(?:hi+|hey+|hello+|hiya|howdy|good (?:morning|afternoon|evening)|namaste)(?: there)?(?: cleo| assistant| ai)?(?: how are you)?$/.test(
      text,
    ) ||
    /^(?:how are you|are you there|hello again)$/.test(text) ||
    /^👋\p{Emoji_Modifier}?$/u.test(message)
  )
    return "Hi! How can I help you today?";
  if (/^(?:thanks|thank you|thx)(?: cleo)?$/.test(text))
    return "You’re welcome!";
  if (/^(?:bye|goodbye|good night)(?: cleo)?$/.test(text)) return "Goodbye!";
}

export const modelInfo = {
  [claude]: { label: "Claude Sonnet 5.5", provider: "Anthropic" },
  [claudeCLI]: { label: "Claude CLI", provider: "Claude CLI" },
  [lightning]: { label: "NVIDIA · Lightning", provider: "NVIDIA" },
  [bolt]: { label: "NVIDIA · Bolt", provider: "NVIDIA" },
  [superVL]: { label: "NVIDIA · Super VL 120B", provider: "NVIDIA" },
};
