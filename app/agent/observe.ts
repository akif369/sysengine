type Control = HTMLButtonElement | HTMLInputElement | HTMLSelectElement;
const clean = (s = "") => s.replace(/\s+/g, " ").trim();
const excluded =
  ".cleo-launch,.agent-toggle,.ai-icon,[inert],[hidden],[aria-hidden=true],details:not([open])";

function roots() {
  // Slips and the token board open above the workspace and block the rest of it.
  const modal =
    document.querySelector<HTMLElement>(
      ".opd-preview[open], .token-board[open]",
    ) ??
    document.querySelector<HTMLElement>(".shell .dialog, .shell.menu nav");
  if (modal) return [modal];
  return Array.from(
    document.querySelectorAll<HTMLElement>(
      ".shell > nav, .shell .workspace-header, .shell main",
    ),
  ).filter((el) => el.offsetWidth);
}

function kindOf(el: Control) {
  if (
    el.closest("[data-human], .approval, details") ||
    el.matches(
      '#approval-phrase,[name="phrase"],[name="password"],[autocomplete$="password"],.danger',
    ) ||
    (el instanceof HTMLButtonElement &&
      el.form &&
      el.type === "submit" &&
      !el.matches("[data-review-draft]"))
  )
    return "human";
  if (el.matches(":disabled, [readonly], [aria-disabled=true]"))
    return "disabled";
  if (el instanceof HTMLButtonElement) return "button";
  if (el instanceof HTMLSelectElement) return "select";
  if (el.type === "checkbox" || el.type === "date" || el.type === "text")
    return el.type;
  return "human";
}

function describe(el: Control, id: number, agentFocus?: HTMLElement) {
  const kind = kindOf(el);
  const label = clean(
    el.getAttribute("aria-label") ||
      el.title ||
      (el instanceof HTMLButtonElement
        ? el.innerText
        : el.labels?.[0]?.innerText.split("\n")[0] ||
          el.getAttribute("placeholder") ||
          el.name),
  ).slice(0, 300);
  const row = el.closest<HTMLElement>("tr,.entry,.doctor-card");
  const field = !(el instanceof HTMLButtonElement);
  const value =
    kind === "human"
      ? undefined
      : field
        ? el.type === "checkbox"
          ? String((el as HTMLInputElement).checked)
          : el.value.slice(0, 800)
        : el.getAttribute("aria-current") ||
          el.getAttribute("aria-pressed") ||
          el.getAttribute("aria-checked") ||
          (el.classList.contains("chosen") ? "active" : undefined);
  let choices: string | undefined;
  if (kind === "select" && el instanceof HTMLSelectElement) {
    const items = [];
    let length = 0;
    for (const opt of el.options) {
      if (opt.disabled) continue;
      const item = opt.value + "=" + opt.label;
      if ((length += item.length + 3) > 4300) {
        items.push("… more options, use lookup");
        break;
      }
      items.push(item);
    }
    choices = items.join(" | ");
  }
  return {
    id,
    kind,
    label,
    patientId: el.dataset.patientId ? Number(el.dataset.patientId) : undefined,
    value,
    choices,
    required: (field && el.required) || undefined,
    context: row ? clean(row.innerText).slice(0, 400) : undefined,
    focused: el === agentFocus || undefined,
  };
}

function available(el: Control) {
  return (
    el.isConnected &&
    !!el.getClientRects().length &&
    !el.closest(excluded) &&
    getComputedStyle(el).visibility === "visible"
  );
}

export function observe(agentFocus?: HTMLElement) {
  const scope = roots();
  const elements = scope
    .flatMap((root) =>
      Array.from(root.querySelectorAll<Control>("button,input,select")),
    )
    .filter(available)
    .slice(0, 180);
  const controls = elements.map((el, i) => describe(el, i + 1, agentFocus));
  const text = scope
    .map((el) => el.innerText)
    .join("\n")
    .replace(/\n+/g, "\n")
    .slice(0, 8000);
  const page = document.querySelector("h1")?.textContent || "Workspace";
  // Keep the exact nodes local. A new row with the same index is not a valid target.
  function resolve(id: number) {
    const el = elements[id - 1];
    if (!el || !available(el) || !roots().some((r) => r.contains(el))) return;
    const original = controls[id - 1];
    const current = describe(el, id, agentFocus);
    if (JSON.stringify(current) !== JSON.stringify(original)) return;
    return { el, control: original };
  }
  return { screen: { page, text, controls }, resolve };
}
export type Snapshot = ReturnType<typeof observe>;
