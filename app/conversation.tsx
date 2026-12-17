import { useEffect, useRef } from "react";
import {
  Check,
  ShieldCheck,
  Sparkles,
  Trash2,
  LoaderCircle,
  ArrowUpRight,
} from "lucide-react";

export type Turn = {
  question?: string;
  reply?: string;
  fallback?: boolean;
  tool?: string;
  suggestions?: string[];
};

export function Conversation({
  thread,
  busy,
  ask,
}: {
  thread: Turn[];
  busy: boolean;
  ask?: (text: string) => void;
}) {
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    end.current?.scrollIntoView({ block: "nearest" });
  }, [thread, busy]);
  return (
    <div className="transcript" role="log" aria-label="Conversation with Cleo">
      {thread.map(({ question, reply, tool, fallback }, i) => {
        const pending = busy && i === thread.length - 1;
        return (
          <div key={i} className="turn">
            {question && <article>{question}</article>}
            <div className="byline">
              <Sparkles /> Cleo
            </div>
            {fallback && (
              <small role="status" className="fallback">
                NVIDIA unavailable · Using local commands
              </small>
            )}
            {(tool || pending) && (
              <div className="tool-note">
                {pending ? (
                  <LoaderCircle className="spin" />
                ) : tool === "Waiting for approval" ? (
                  <ShieldCheck />
                ) : (
                  <Check />
                )}
                {tool || "Working…"}
              </div>
            )}
            {(reply || !pending) && <p>{reply || "Stopped."}</p>}
            {ask &&
              !pending &&
              i === thread.length - 1 &&
              thread[i].suggestions?.map((text) => (
                <button
                  key={text}
                  className="next-step"
                  onClick={() => ask(text)}
                >
                  {text}
                  <ArrowUpRight />
                </button>
              ))}
          </div>
        );
      })}
      <div ref={end} />
    </div>
  );
}

type Approval = { word: string; title: string; detail: string };
export function ApprovalBox({
  approval,
  phrase,
  onChange,
}: {
  approval: Approval;
  phrase: string;
  onChange: (value: string) => void;
}) {
  const deleting = approval.word === "DELETE";
  const Icon = deleting ? Trash2 : ShieldCheck;
  return (
    <div className={"approval" + (deleting ? " destructive" : "")}>
      <h3>
        <Icon />
        {approval.title}
      </h3>
      <p id="approval-detail">{approval.detail}</p>
      <label htmlFor="approval-phrase">
        Type <code>{approval.word}</code> to continue
      </label>
      <input
        id="approval-phrase"
        aria-describedby="approval-detail"
        autoComplete="off"
        spellCheck={false}
        maxLength={20}
        required
        value={phrase}
        onChange={(e) => onChange(e.target.value)}
      />
      <small>Only you can approve this request. Expires in 5 minutes.</small>
    </div>
  );
}
