import { useEffect, useRef, useState } from "react";
import { api, ApiError, type Row } from "../client";
import { scheduleFor } from "../schedule";
import { modelInfo } from "../models.mjs";
import { recentExchanges, type Exchange } from "../model-turn";
import type { Turn } from "../conversation";
import type { Mark } from "../workspace-cursor";
import { observe } from "./observe";
import { act, pause, type Action } from "./act";

function searchPatients(query: string, db: Row) {
  const normalize = (s: string) => s.trim().replace(/\s+/g, " ").toLowerCase();
  const term = normalize(query);
  const matches = db.patients.filter(
    (p: Row) =>
      normalize(p.name).includes(term) ||
      p.phone.includes(term) ||
      "#" + p.id === term,
  );
  return {
    query,
    total: matches.length,
    matches: matches
      .slice(0, 10)
      .map(({ id, name, phone, dob }: Row) => ({ id, name, phone, dob })),
  };
}

function lookupAvailability(
  a: Extract<Action, { action: "availability" }>,
  db: Row,
) {
  const { availability, openCount, visits } = scheduleFor(
    db,
    a.day,
    a.doctor,
    a.patient,
  );
  return (
    a.day +
    " IST · " +
    visits.length +
    " booked, " +
    openCount +
    " available. " +
    JSON.stringify(availability.slice(0, 10))
  );
}

type Events = {
  update: (change: Partial<Turn>) => void;
  state: () => { saving: boolean; review: boolean; db: Row };
  showChat: (show: boolean) => void;
  reduce: boolean;
};

export function useScreenAgent({ update, state, showChat, reduce }: Events) {
  const history = useRef<Exchange[]>([]);
  const continuation = useRef<{
    steps: string[];
    answers: string[];
    queries: string[];
  }>(undefined);
  const controller = useRef<AbortController>(null);
  const receipt = useRef("");
  const [running, setRunning] = useState(false);
  const [mark, setMark] = useState<Mark>();
  const [progress, setProgress] = useState("");
  const current = () => !!controller.current;

  function stop() {
    if (!current()) return;
    controller.current.abort();
    controller.current = null;
    setRunning(false);
    setMark(undefined);
    update({ reply: "Stopped. You can continue manually.", tool: undefined });
  }

  useEffect(() => () => controller.current?.abort(), []);
  useEffect(() => {
    if (!running) return;
    function manual(e: Event) {
      if (!e.isTrusted) return;
      if (e instanceof KeyboardEvent && e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        stop();
        return;
      }
      if ((e.target as Element)?.closest?.(".stop-agent")) return;
      if (state().review && (e.target as Element)?.closest?.(".dialog")) {
        setMark(undefined);
        return;
      }
      stop();
    }
    document.addEventListener("pointerdown", manual, true);
    document.addEventListener("keydown", manual, true);
    document.addEventListener("wheel", manual, true);
    return () => {
      document.removeEventListener("pointerdown", manual, true);
      document.removeEventListener("keydown", manual, true);
      document.removeEventListener("wheel", manual, true);
    };
  }, [running]);

  async function start(message: string, model: string) {
    if (current()) return;
    const task = new AbortController();
    const { signal } = task;
    controller.current = task;
    receipt.current = "";
    setRunning(true);
    const { steps, answers, queries } = continuation.current ?? {
      steps: [],
      answers: [],
      queries: [],
    };
    const taskMessages = [...answers, message].slice(-6);
    continuation.current = undefined;
    // Keep the question attached to its answer across navigation and follow-ups.
    // Rebuild the results from the refreshed workspace after a confirmed save.
    let source = state().db.patients;
    let searches = queries.map((query) => searchPatients(query, state().db));
    const activity: string[] = [];
    const report = (progress: string) => {
      setProgress(progress);
      update({ progress, activity: [...activity] });
    };
    function record(result: string, summary = result) {
      steps.push(result.slice(0, 2000));
      activity.push(summary.slice(0, 180));
      report("Reading the screen…");
    }
    function finish(reply: string, tool?: string) {
      update({ reply, tool, provider: modelInfo[model].label });
      history.current = recentExchanges([
        ...history.current,
        { question: message, answer: reply },
      ]);
    }
    if (innerWidth <= 1050) showChat(false);
    const attempts = new Map<string, number>();
    let previous = "",
      consecutive = 0;
    try {
      report("Reading the screen…");
      for (let i = 0; i < 40; i++) {
        await pause(90, signal);
        // Wait for server validation and React's rendering of the review.
        for (let n = 0; state().saving; n++) {
          if (n >= 300) throw Error("Review timeout");
          await pause(100, signal);
        }
        // A fast confirmation can finish between frames. Consume its receipt
        // before asking for the next action even if the dialog already closed.
        if (state().review || receipt.current) {
          report("Waiting for your confirmation");
          const target = document.querySelector<HTMLElement>(
            "#approval-phrase, #field-review:not(:disabled)",
          );
          if (target) {
            target.scrollIntoView({ block: "nearest" });
            setMark({ element: target });
          }
          const deadline = Date.now() + 300000;
          while (state().review && !receipt.current && Date.now() < deadline)
            await pause(100, signal);
          setMark(undefined);
          if (!receipt.current) {
            update({
              reply: state().review
                ? "The review timed out. Please check the form."
                : "Review closed. I’ve stopped here.",
            });
            return;
          }
          record("Confirmed by user. " + receipt.current);
          receipt.current = "";
          await pause(100, signal);
        }
        const snapshot = observe();
        if (source !== state().db.patients) {
          source = state().db.patients;
          searches = queries.map((query) => searchPatients(query, state().db));
        }
        report("Choosing the next action…");
        const a: Action = await api(
          "agent",
          {
            model,
            message,
            history: history.current,
            taskMessages,
            patientSearches: searches,
            steps: steps.slice(-16),
            screen: snapshot.screen,
          },
          signal,
        );
        signal.throwIfAborted();
        const proposal = JSON.stringify(a);
        consecutive = proposal === previous ? consecutive + 1 : 1;
        previous = proposal;
        const fingerprint = JSON.stringify([
          a,
          snapshot.screen.page,
          snapshot.screen.text,
          snapshot.screen.controls.map((c) => [c.label, c.value]),
        ]);
        const attemptsHere = (attempts.get(fingerprint) ?? 0) + 1;
        attempts.set(fingerprint, attemptsHere);
        if (consecutive >= 3 || attemptsHere >= 3) {
          update({
            reply:
              "I stopped because I kept trying the same action. Please check the workspace.",
          });
          showChat(true);
          return;
        }
        if (a.action === "ask" || a.action === "done") {
          if (a.action === "ask") {
            continuation.current = {
              steps: steps.slice(-12),
              answers: taskMessages,
              queries,
            };
          }
          finish(
            a.message,
            a.action === "ask" ? "Waiting for your answer" : undefined,
          );
          showChat(true);
          return;
        }
        if (a.action === "patients") {
          const result = searchPatients(a.query, state().db);
          queries.push(a.query);
          searches.push(result);
          if (queries.length > 6) {
            queries.shift();
            searches.shift();
          }
          record(
            "Searched patients · " + a.query,
            "Searched patients · " +
              a.query +
              " · " +
              (result.total === 0
                ? "No matches"
                : result.total === 1
                  ? "1 match"
                  : result.total + " matches"),
          );
          continue;
        }
        if (a.action === "availability") {
          record(
            lookupAvailability(a, state().db),
            "Checked availability · " + a.day,
          );
          continue;
        }
        if (a.action === "scroll") {
          const area = document.querySelector<HTMLElement>(
            ".shade, .menu nav, main",
          );
          area?.scrollBy({
            top: (a.direction === "down" ? 1 : -1) * area.clientHeight * 0.8,
            behavior: "instant",
          });
          record("Scrolled " + a.direction);
          continue;
        }
        const label = snapshot.screen.controls[a.target - 1]?.label;
        report("Using " + (label || "control") + "…");
        const result = await act(a, snapshot, {
          signal,
          reduce,
          mark: setMark,
        });
        signal.throwIfAborted();
        record(result);
        if (a.action === "point" && result.startsWith("Pointed")) {
          finish(a.message, "Your turn");
          if (innerWidth > 1050) showChat(true);
          await pause(2400, signal);
          showChat(true);
          return;
        }
      }
      update({
        reply:
          "I reached the 40-step limit and stopped. Please check the workspace.",
      });
      showChat(true);
    } catch (error) {
      if (signal.aborted) return;
      update({
        providerError:
          error instanceof ApiError
            ? error.message
            : "The agent was interrupted. Check the workspace before retrying.",
      });
      showChat(true);
    } finally {
      if (controller.current === task) {
        controller.current = null;
        setRunning(false);
        setMark(undefined);
      }
    }
  }
  return {
    running,
    mark,
    progress,
    current,
    start,
    stop,
    signal: () => controller.current?.signal,
    saved: (text: string) => {
      receipt.current = text;
    },
    reset: () => {
      stop();
      history.current = [];
      continuation.current = undefined;
    },
  };
}
