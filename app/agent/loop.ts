import { useEffect, useRef, useState } from "react";
import { api, ApiError, type Row } from "../client";
import { scheduleFor } from "../schedule";
import { modelInfo } from "../models.mjs";
import { registrationSource } from "../patient-details.mjs";
import { recentExchanges, type Exchange } from "../model-turn";
import type { Turn } from "../conversation";
import type { Mark } from "../workspace-cursor";
import { observe, type Snapshot } from "./observe";
import { act, pause, type Action } from "./act";

function searchPatients(query: string, db: Row, exactPhone = false) {
  const normalize = (s: string) => s.trim().replace(/\s+/g, " ").toLowerCase();
  const term = normalize(query);
  const matches = db.patients.filter(
    (p: Row) =>
      normalize(p.name).includes(term) ||
      (exactPhone ? p.phone === term : p.phone.includes(term)) ||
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

// A single field edit has a definite end. Only use an editable dropdown
// already on screen and never infer a booking or pick among multiple people.
function patientSelection(query: string, snapshot: Snapshot, db: Row): Action {
  const field = snapshot.screen.controls.find(
    (c) => c.kind === "select" && c.label === "Patient",
  );
  const done = (message: string): Action => ({ action: "done", message });
  if (!field) return done("Open a form with an editable Patient field first.");
  const { total, matches } = searchPatients(query, db, true);
  if (!total)
    return done("No matching patient found. I left the form unchanged.");
  if (total > 1)
    return done(
      "More than one patient matches. Use the patient ID, for example “select patient #123”.",
    );
  const patient = matches[0];
  if (field.value === String(patient.id))
    return done(patient.name + " is already selected.");
  return { action: "select", target: field.id, value: String(patient.id) };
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
    registered: number;
  }>(undefined);
  const controller = useRef<AbortController>(null);
  const edited = useRef<WeakSet<EventTarget>>(null);
  const receipt = useRef<{ text: string; newPatient: boolean }>(null);
  const [running, setRunning] = useState(false);
  const [mark, setMark] = useState<Mark>();
  const [progress, setProgress] = useState("");
  const current = () => !!controller.current;

  function stop(reply = "Stopped. You can continue manually.") {
    if (!current()) return;
    controller.current.abort();
    controller.current = null;
    setRunning(false);
    setMark(undefined);
    update({ reply, tool: undefined });
  }

  useEffect(() => () => controller.current?.abort(), []);
  useEffect(() => {
    if (!running) return;
    function manual(e: Event) {
      if (!e.isTrusted || !current()) return;
      if (e instanceof KeyboardEvent && e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        stop();
        return;
      }
      const el = e.target;
      if (
        !(el instanceof Element) ||
        el.closest("aside,.stop-agent,.agent-toggle,.ai-icon,.cleo-launch")
      )
        return;
      if (state().review && el.closest(".dialog")) {
        // Don't rerender a controlled approval field during input capture.
        if (e.type !== "input") setMark(undefined);
        return;
      }
      // Reading, scrolling and typing elsewhere don't take over the task.
      // Remember manual edits even after the user moves to another field.
      if (e.type === "input") {
        edited.current.add(el);
        return;
      }
      if (
        e.type === "click" &&
        el.closest("button,.page-2 tbody tr,.page-7 tbody tr")
      )
        stop();
      if (
        e instanceof KeyboardEvent &&
        e.key === "Enter" &&
        el.matches("input")
      )
        stop();
    }
    document.addEventListener("input", manual, true);
    document.addEventListener("click", manual, true);
    document.addEventListener("keydown", manual, true);
    return () => {
      document.removeEventListener("input", manual, true);
      document.removeEventListener("click", manual, true);
      document.removeEventListener("keydown", manual, true);
    };
  }, [running]);

  function reset() {
    stop();
    history.current = [];
    continuation.current = undefined;
  }
  function dismissPending() {
    if (continuation.current) reset();
  }
  async function start(message: string, model: string, destination?: string) {
    if (current()) return;
    const patient = message.match(
      /^(?:please )?select (?:the )?patient (?:named )?["“]?([^"\n”]+?)["”]?[.!]?$/i,
    )?.[1];
    const selection =
      patient && !/\b(?:and|then|for|with|book|schedule)\b/i.test(patient)
        ? patient
        : undefined;
    if (selection || destination || registrationSource(message)) reset();
    const task = new AbortController();
    const { signal } = task;
    controller.current = task;
    edited.current = new WeakSet();
    let agentFocus: HTMLElement | undefined;
    receipt.current = null;
    setRunning(true);
    const { steps, answers, queries } = continuation.current ?? {
      steps: [],
      answers: [],
      queries: [],
    };
    let registered = continuation.current?.registered ?? 0;
    const taskMessages = [...answers, message];
    const multiple = !!registrationSource(taskMessages[0]);
    if (taskMessages.length > 6) taskMessages.splice(multiple ? 1 : 0, 1);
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
      update({
        reply,
        tool,
        provider: selection ? undefined : modelInfo[model].label,
      });
      history.current = recentExchanges([
        ...history.current,
        { question: message, answer: reply },
      ]);
    }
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
          record("Confirmed by user. " + receipt.current.text);
          if (multiple && receipt.current.newPatient) {
            registered++;
            // An answer about this person must never fill the next form.
            taskMessages.splice(1);
            queries.length = 0;
            searches = [];
          }
          receipt.current = null;
          await pause(100, signal);
        }
        const snapshot = observe(agentFocus);
        // A plain navigation request is finished once the requested tab is
        // visible. Another click would reset its search and filters.
        if (
          activity.length &&
          destination === snapshot.screen.page.toLowerCase() &&
          !document.querySelector(".shell .dialog, .shell.menu nav")
        ) {
          finish("Opened " + snapshot.screen.page + ".");
          return;
        }
        if (source !== state().db.patients) {
          source = state().db.patients;
          searches = queries.map((query) => searchPatients(query, state().db));
        }
        report("Choosing the next action…");
        const a: Action = selection
          ? patientSelection(selection, snapshot, state().db)
          : await api(
              "agent",
              {
                model,
                message: taskMessages.at(-1),
                ...(registered ? { registered } : {}),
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
              registered,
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
          focus: (el) => {
            agentFocus = el;
          },
          checkEdit: (el) => {
            if (document.activeElement === el || edited.current.has(el)) {
              stop(
                "I stopped because you’re editing the same field. Your entry takes priority.",
              );
              signal.throwIfAborted();
            }
          },
        });
        signal.throwIfAborted();
        record(result);
        if (selection) {
          finish(result);
          return;
        }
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
    saved: (text: string, newPatient: boolean) => {
      receipt.current = { text, newPatient };
    },
    reset,
    dismissPending,
  };
}
