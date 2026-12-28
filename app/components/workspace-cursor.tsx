import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  animate,
  motion,
  useMotionValue,
  useSpring,
  useTransform,
  useVelocity,
} from "motion/react";
import { ArrowLeft, ArrowRight, Check, Sparkles, X } from "lucide-react";
import { controlsFor, guideTargets } from "../../shared/workflow.mjs";
import { wait } from "../assistant/parse";
import type { Decision } from "../assistant/assistant";

type View = NonNullable<Decision["view"]>;
type Step = {
  target: keyof typeof guideTargets;
  tip: string;
  chapter?: string;
};
type Tour = Step & {
  chapters: Step[];
  index: number;
  count: number;
  choose: (delta: number) => void;
};
export type Mark = {
  element: HTMLElement;
  tour?: Tour;
  press?: boolean;
  /** Cleo is deciding the next action; the hand rests where it last acted. */
  thinking?: boolean;
};

// The hand survives remounts (review dialogs, page changes) by remembering
// where it last rested, so it never snaps back to the corner mid-task.
let resting: { x: number; y: number } | undefined;
function aim(box: DOMRect) {
  return {
    x: Math.min(
      innerWidth - 36,
      box.left + Math.min(box.width * 0.64, box.width - 4) - 13,
    ),
    y: Math.min(innerHeight - 48, box.bottom - 10),
  };
}
/** How long the hand needs to glide to `element`, so actions wait for arrival. */
export function travel(element: HTMLElement) {
  const to = aim(element.getBoundingClientRect());
  const from = resting ?? { x: innerWidth * 0.79, y: innerHeight * 0.78 };
  const distance = Math.hypot(to.x - from.x, to.y - from.y);
  return Math.round(Math.min(720, 240 + Math.sqrt(distance) * 14));
}
/** Human typing rhythm: uneven keystrokes, a beat longer after spaces. */
export function keystroke(base: number, letter: string) {
  return base * (0.55 + Math.random() * 0.9) * (letter === " " ? 1.6 : 1);
}
// x leads y slightly, which bends every move into a soft natural arc.
const glideX = {
  type: "spring",
  stiffness: 210,
  damping: 26,
  mass: 0.9,
} as const;
const glideY = {
  type: "spring",
  stiffness: 165,
  damping: 24,
  mass: 1,
} as const;
const ring = { type: "spring", stiffness: 260, damping: 30 } as const;

export async function runCursor({
  view,
  steps,
  page,
  role,
  reduce,
  signal,
  mark,
  menu,
  navigate,
  type,
  progress,
}: {
  view?: View;
  steps?: Step[];
  page: number;
  role: string;
  reduce: boolean;
  signal: AbortSignal;
  mark: (value: Mark) => void;
  menu: (open: boolean) => void;
  navigate: (view: View) => void;
  type: (text: string) => void;
  progress: (text: string) => void;
}) {
  const pause = async (ms: number) => {
    await wait(reduce ? 0 : ms);
    signal.throwIfAborted();
  };
  // Wait for React to mount the new page, including the mobile navigation drawer.
  async function locate(selector: string) {
    for (let attempt = 0; attempt < 24; attempt++) {
      signal.throwIfAborted();
      const el = document.querySelector<HTMLElement>(selector);
      if (el?.offsetWidth) {
        el.scrollIntoView({ block: "nearest", inline: "nearest" });
        return el;
      }
      await wait(25);
    }
    throw new Error("Control unavailable");
  }
  async function point(element: HTMLElement, press = false) {
    const glide = travel(element);
    mark({ element });
    await pause(glide);
    if (press) {
      mark({ element, press: true });
      await pause(185);
    }
  }
  async function visit(destination: View) {
    if (innerWidth <= 800) menu(true);
    const nav = await locate("#nav-" + destination.page);
    progress("Opening " + nav.innerText.split("\n")[0] + "…");
    await point(nav, true);
    navigate(destination);
    page = destination.page;
    await pause(80);
  }
  if (view) {
    await visit(view);
    if (view.search && [1, 2, 3, 4, 5, 7].includes(view.page)) {
      const box = await locate(".tools .search");
      const input = box.querySelector("input");
      progress("Typing in search…");
      await point(box, true);
      const write = (value: string) => {
        if (!input?.isConnected || document.activeElement === input)
          throw new Error("Search is being edited");
        type(value);
      };
      const letters = Array.from(view.search);
      if (reduce) write(view.search);
      else {
        let value = "";
        for (const letter of letters) {
          signal.throwIfAborted();
          value += letter;
          write(value);
          await pause(keystroke(Math.min(100, 2200 / letters.length), letter));
        }
      }
      await pause(420);
    } else await point(await locate(".workspace-header h1"));
    return;
  }
  const allowed = controlsFor(role);
  for (let index = 0; index < steps.length;) {
    const step = steps[index];
    if (!allowed.includes(step.target)) throw new Error("Control unavailable");
    const [destination, selector] = guideTargets[step.target] as [
      number,
      string,
      ...string[],
    ];
    if (destination >= 0 && (destination !== page || index === 0))
      await visit({ page: destination });
    progress("Walkthrough · " + (index + 1) + " of " + steps.length);
    const element = await locate(selector);
    await point(element);
    const delta = await new Promise<number>((resolve, reject) => {
      const abort = () => reject(signal.reason);
      signal.addEventListener("abort", abort, { once: true });
      const choose = (delta: number) => {
        signal.removeEventListener("abort", abort);
        resolve(delta);
      };
      mark({
        element,
        tour: { ...step, chapters: steps, index, count: steps.length, choose },
      });
    });
    signal.throwIfAborted();
    if (!delta) return false;
    index += delta;
  }
  return true;
}

export function WorkspaceCursor({
  mark,
  reduce,
}: {
  mark: Mark;
  reduce: boolean;
}) {
  const { element, tour, press, thinking } = mark;
  const card = useRef<HTMLDivElement>(null);
  const start = resting ?? { x: innerWidth * 0.79, y: innerHeight * 0.78 };
  const hx = useMotionValue(
    reduce ? aim(element.getBoundingClientRect()).x : start.x,
  );
  const hy = useMotionValue(
    reduce ? aim(element.getBoundingClientRect()).y : start.y,
  );
  // Lean into the direction of travel, then settle upright.
  const lean = useSpring(
    useTransform(useVelocity(hx), [-2400, 0, 2400], [-27, -14, -1], {
      clamp: true,
    }),
    { stiffness: 320, damping: 28 },
  );
  const next = useRef<HTMLButtonElement>(null);
  const [bounds, setBounds] = useState(() => element.getBoundingClientRect());
  const [pos, setPos] = useState({ left: 0, top: 0 });
  useLayoutEffect(() => {
    function measure() {
      if (!element.isConnected || !element.offsetWidth) return;
      const box = element.getBoundingClientRect();
      setBounds(box);
      if (!card.current) return;
      const { offsetWidth: w, offsetHeight: h } = card.current;
      const left = Math.max(
        12,
        Math.min(innerWidth - w - 12, box.left + box.width / 2 - w / 2),
      );
      const top =
        box.bottom + 68 + h < innerHeight ? box.bottom + 56 : box.top - h - 16;
      setPos({ left, top: Math.max(12, Math.min(innerHeight - h - 12, top)) });
    }
    measure();
    next.current?.focus({ preventScroll: true });
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    if (card.current) observer.observe(card.current);
    window.addEventListener("resize", measure);
    window.addEventListener("scroll", measure, true);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", measure);
      window.removeEventListener("scroll", measure, true);
    };
  }, [element, tour]);
  const { x, y } = aim(bounds);
  useEffect(() => {
    resting = { x, y };
    if (reduce) {
      hx.set(x);
      hy.set(y);
      return;
    }
    const moves = [animate(hx, x, glideX), animate(hy, y, glideY)];
    return () => moves.forEach((m) => m.stop());
  }, [x, y, reduce]);
  const last = tour && tour.index === tour.count - 1;
  const frame = {
    left: bounds.left - 4,
    top: bounds.top - 4,
    width: bounds.width + 8,
    height: bounds.height + 8,
  };
  const pointer = (
    <>
      <motion.div
        aria-hidden="true"
        className={
          "cleo-focus" +
          (tour ? " teaching" : "") +
          (thinking ? " thinking" : "")
        }
        initial={reduce ? false : { ...frame, opacity: 0, scale: 1.06 }}
        animate={{ ...frame, opacity: 1, scale: 1 }}
        transition={reduce ? { duration: 0 } : ring}
      />
      <motion.div
        aria-hidden="true"
        className={
          "cleo-hand" + (press ? " press" : "") + (thinking ? " thinking" : "")
        }
        style={{ x: hx, y: hy }}
      >
        <motion.svg
          viewBox="0 0 32 34"
          strokeLinejoin="round"
          strokeLinecap="round"
          style={{ rotate: lean }}
        >
          <path d="M10.5 19V4.5a2.65 2.65 0 0 1 5.3 0V14v-2a2.5 2.5 0 0 1 5 0v2.7-1.3a2.5 2.5 0 0 1 5 0v2.5-.6a2.35 2.35 0 0 1 4.7 0v5.1c0 6.8-3.8 11.5-10.8 11.5H18c-4.1 0-6.6-1.3-9.2-4.4l-6.5-8a2.7 2.7 0 0 1 3.9-3.7l4.3 4Z" />
        </motion.svg>
        <b className={x > innerWidth - 96 ? "flip" : ""}>
          {thinking ? "Cleo · thinking" : "Cleo"}
        </b>
      </motion.div>
      {tour && (
        <div
          ref={card}
          className="cleo-tip"
          style={pos}
          role="dialog"
          aria-label="Cleo walkthrough"
          aria-describedby="cleo-instruction"
        >
          <div className="tip-top">
            <Sparkles /> Cleo
            <span>
              {tour.index + 1} / {tour.count}
            </span>
            <button
              aria-label="Close walkthrough"
              onClick={() => tour.choose(0)}
            >
              <X />
            </button>
          </div>
          {tour.chapter && (
            <>
              <progress
                aria-label="Walkthrough progress"
                value={tour.index + 1}
                max={tour.count}
              />
              <select
                aria-label="Tour chapter"
                value={tour.chapter}
                onChange={(e) => {
                  const i = tour.chapters.findIndex(
                    (s) => s.chapter === e.target.value,
                  );
                  if (i >= 0 && i !== tour.index) tour.choose(i - tour.index);
                }}
              >
                {[...new Set(tour.chapters.map((s) => s.chapter))].map(
                  (name) => (
                    <option key={name}>{name}</option>
                  ),
                )}
              </select>
            </>
          )}
          <p id="cleo-instruction" aria-live="polite">
            {tour.tip}
          </p>
          <div className="tip-actions">
            {tour.index > 0 && (
              <button onClick={() => tour.choose(-1)}>
                <ArrowLeft />
                Back
              </button>
            )}
            <button
              className="primary"
              ref={next}
              onClick={() => tour.choose(1)}
            >
              {last ? "Finish" : "Next"}
              {last ? <Check /> : <ArrowRight />}
            </button>
          </div>
        </div>
      )}
    </>
  );
  // An open native dialog covers everything outside it, including the hand.
  const layer = element.closest("dialog");
  return layer ? createPortal(pointer, layer) : pointer;
}
