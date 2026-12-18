import { useLayoutEffect, useRef, useState } from "react";
import { motion } from "motion/react";
import { ArrowLeft, ArrowRight, Check, Sparkles, X } from "lucide-react";
import { controlsFor, guideTargets } from "./workflow.mjs";
import { wait } from "./agent";
import type { Decision } from "./assistant";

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
export type Mark = { element: HTMLElement; tour?: Tour; press?: boolean };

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
    mark({ element });
    await pause(460);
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
          await pause(Math.min(100, 2200 / letters.length));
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
  const { element, tour, press } = mark;
  const card = useRef<HTMLDivElement>(null);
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
  const x = Math.min(
    innerWidth - 36,
    bounds.left + Math.min(bounds.width * 0.64, bounds.width - 4) - 13,
  );
  const y = Math.min(innerHeight - 48, bounds.bottom - 10);
  const last = tour && tour.index === tour.count - 1;
  return (
    <>
      <div
        aria-hidden="true"
        className={"cleo-focus" + (tour ? " teaching" : "")}
        style={{
          left: bounds.left - 4,
          top: bounds.top - 4,
          width: bounds.width + 8,
          height: bounds.height + 8,
        }}
      />
      <motion.div
        aria-hidden="true"
        className={"cleo-hand" + (press ? " press" : "")}
        initial={
          reduce ? false : { x: innerWidth * 0.79, y: innerHeight * 0.78 }
        }
        animate={{ x, y }}
        transition={{ duration: reduce ? 0 : 0.43, ease: [0.26, 0.7, 0.25, 1] }}
      >
        <svg viewBox="0 0 32 34" strokeLinejoin="round" strokeLinecap="round">
          <path d="M10.5 19V4.5a2.65 2.65 0 0 1 5.3 0V14v-2a2.5 2.5 0 0 1 5 0v2.7-1.3a2.5 2.5 0 0 1 5 0v2.5-.6a2.35 2.35 0 0 1 4.7 0v5.1c0 6.8-3.8 11.5-10.8 11.5H18c-4.1 0-6.6-1.3-9.2-4.4l-6.5-8a2.7 2.7 0 0 1 3.9-3.7l4.3 4Z" />
        </svg>
        <b className={x > innerWidth - 96 ? "flip" : ""}>Cleo</b>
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
}
