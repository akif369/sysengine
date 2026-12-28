import type { z } from "zod";
import type { actionSchema } from "../../shared/agent-schema.mjs";
import { keystroke, travel, type Mark } from "../components/workspace-cursor";
import type { Snapshot } from "./observe";

export type Action = z.output<typeof actionSchema>;
export type Driver = {
  signal: AbortSignal;
  reduce: boolean;
  mark: (mark?: Mark) => void;
  focus: (element: HTMLElement) => void;
  checkEdit: (element: HTMLElement) => void;
};

export function pause(ms: number, signal: AbortSignal) {
  signal.throwIfAborted();
  return new Promise<void>((resolve, reject) => {
    const stop = () => {
      clearTimeout(timer);
      reject(signal.reason);
    };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", stop);
      resolve();
    }, ms);
    signal.addEventListener("abort", stop, { once: true });
  });
}

function input(el: HTMLInputElement, value: string) {
  // Bypass React's own value tracker so controlled inputs and react-hook-form
  // both receive the same bubbling input event as a normal edit.
  Object.getOwnPropertyDescriptor(
    HTMLInputElement.prototype,
    "value",
  )!.set!.call(el, value);
  el.dispatchEvent(
    new InputEvent("input", {
      bubbles: true,
      inputType: "insertText",
      data: value.slice(-1),
    }),
  );
}
function select(el: HTMLSelectElement, value: string) {
  const options = Array.from(el.options).filter((o) => !o.disabled);
  const labels = options.filter((o) => o.label === value);
  const opt =
    options.find((o) => o.value === value) ||
    (labels.length === 1 && labels[0]);
  if (!opt) return;
  el.value = opt.value;
  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.dispatchEvent(new Event("change", { bubbles: true }));
  return opt;
}

const stale =
  "Blocked. The control changed or is no longer available. Look again.";
const blocked = "Blocked. Use a matching editable control or ask the user.";
export async function act(
  a: Extract<Action, { target: number }>,
  snapshot: Snapshot,
  driver: Driver,
) {
  const { signal, reduce, mark } = driver;
  signal.throwIfAborted();
  const target = snapshot.resolve(a.target);
  if (!target) return stale;
  const {
    el,
    control: { kind, label },
  } = target;
  if (a.action !== "point" && (kind === "human" || kind === "disabled"))
    return blocked;
  const checkEdit = () => {
    if (
      kind !== "button" &&
      a.action !== "point" &&
      !(a.action === "press" && a.key === "Tab")
    )
      driver.checkEdit(el);
  };
  checkEdit();
  el.scrollIntoView({
    block: "nearest",
    inline: "nearest",
    behavior: "instant",
  });
  const glide = travel(el);
  mark({ element: el });
  await pause(reduce ? 0 : glide, signal);
  checkEdit();
  if (!snapshot.resolve(a.target)) return stale;
  if (a.action === "point") return "Pointed to " + label;
  mark({ element: el, press: true });
  await pause(reduce ? 0 : 155, signal);
  checkEdit();
  if (!snapshot.resolve(a.target)) return stale;
  mark({ element: el });
  // Each event already has an explicit target. Native focus and the text
  // selection belong to the person using the browser, including during Tab.
  driver.focus(el);

  if (
    a.action === "click" ||
    (a.action === "press" && a.key === "Enter" && kind === "button")
  ) {
    if (kind !== "button" && kind !== "checkbox") return blocked;
    const invalid =
      el.matches("[data-review-draft]") &&
      el.form?.querySelector<HTMLInputElement>(":invalid");
    if (invalid)
      return "Blocked. " + invalid.name + " — " + invalid.validationMessage;
    el.click();
    return "Clicked " + label;
  }
  if (a.action === "select" && el instanceof HTMLSelectElement) {
    const opt = select(el, a.value);
    if (!opt) return "Blocked. That option isn't available for " + label;
    await pause(32, signal);
    checkEdit();
    return el.value === opt.value
      ? "Selected " + label + " · " + opt.label
      : stale;
  }
  if (
    a.action === "type" &&
    el instanceof HTMLInputElement &&
    (kind === "date" || kind === "text")
  ) {
    if (el.maxLength >= 0 && a.value.length > el.maxLength)
      return "Blocked. Exceeds maximum length.";
    if (kind === "date") {
      const probe = el.cloneNode() as HTMLInputElement;
      probe.value = a.value;
      if (probe.value !== a.value || !probe.validity.valid)
        return "Blocked. Check the date and use YYYY-MM-DD.";
    }
    const letters = Array.from(a.value);
    if (reduce || kind === "date" || !letters.length) input(el, a.value);
    else {
      let typed = "";
      for (const letter of letters) {
        signal.throwIfAborted();
        if (!el.isConnected || el.readOnly || el.disabled || el.type !== "text")
          return stale;
        typed += letter;
        input(el, typed);
        await pause(
          keystroke(Math.min(75, 1800 / letters.length), letter),
          signal,
        );
        checkEdit();
        if (el.value !== typed) return stale;
      }
    }
    await pause(32, signal);
    checkEdit();
    if (el.value !== a.value) return stale;
    return (
      "Typed " +
      label +
      " · " +
      a.value +
      (el.validity.valid ? "" : " — " + el.validationMessage)
    );
  }
  if (a.action === "press") {
    const { key } = a;
    const send = (name: string) =>
      el.dispatchEvent(
        new KeyboardEvent(name, { key, bubbles: true, cancelable: true }),
      );
    if (key === "Tab") {
      const next = snapshot.screen.controls.find(
        (c) => c.id > a.target && c.kind !== "disabled" && c.kind !== "human",
      );
      if (!next) return blocked;
      const destination = snapshot.resolve(next.id);
      if (!destination) return stale;
      driver.focus(destination.el);
      mark({ element: destination.el });
    } else if (
      key === "Backspace" &&
      kind === "text" &&
      el instanceof HTMLInputElement
    )
      input(el, Array.from(el.value).slice(0, -1).join(""));
    else if (
      (key === "ArrowUp" || key === "ArrowDown") &&
      el instanceof HTMLSelectElement
    ) {
      const option =
        el.options[el.selectedIndex + (key === "ArrowDown" ? 1 : -1)];
      if (!option || !select(el, option.value)) return blocked;
    } else if ((key === "Enter" && el.closest(".search")) || key === "Escape") {
      send("keydown");
      send("keyup");
    } else return blocked;
    return "Pressed " + key + " on " + label;
  }
  return blocked;
}
