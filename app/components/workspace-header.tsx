import { useEffect, useRef, useState } from "react";
import {
  Bell,
  ChevronDown,
  Menu,
  RefreshCw,
  Search,
  Sparkles,
  X,
} from "lucide-react";
import type { Row } from "../lib/client";
import { ThemeButton } from "./preferences";
import { phoneKey } from "../../shared/patient-details.mjs";
import { longWait } from "./opd-queue";

export function WorkspaceHeader({
  db,
  menu,
  setMenu,
  offline,
  refresh,
  title,
  local,
  search,
  setSearch,
  toggle,
  go,
  queue,
  scope,
  side,
  challenge,
  theme,
  prefs,
}: Row) {
  const [panel, setPanel] = useState("");
  const [term, setTerm] = useState("");
  const header = useRef<HTMLElement>(null);
  const { user, appointments, tasks, patients, doctors, today } = db;
  const waiting = appointments.filter(
    (a: Row) => a.day === today && a.status === "Waiting",
  ).length;
  const due = tasks.filter((a: Row) => !a.done && a.day <= today).length;
  const delayed = appointments.filter((a:Row)=>a.day===today && longWait(a,prefs.waitAlert)).length;
  const phone = phoneKey(term);
  const value = local ? search : term;
  const matches = (name: string) =>
    name.toLowerCase().includes(term.trim().toLowerCase());
  const results =
    term.trim() && !local
      ? [
          ...patients
            .filter((p: Row) => matches(p.name) || (phone.length>=7 && phoneKey(p.phone).includes(phone)) || term.trim() === "#"+p.id)
            .slice(0, 5)
            .map((p: Row) => ({
              name: p.name,
              label: "Patient #" + p.id,
              page: 1,
              query: "#" + p.id,
            })),
          ...doctors
            .filter((d: Row) => matches(d.name) || matches(d.department))
            .slice(0, 5)
            .map((d: Row) => ({
              name: d.name,
              label: d.department,
              page: 3,
              query: d.name,
            })),
        ]
      : [];
  useEffect(() => {
    const dismiss = (e: PointerEvent) => {
      if (!header.current?.contains(e.target as Node)) setPanel("");
    };
    document.addEventListener("pointerdown", dismiss);
    return () => document.removeEventListener("pointerdown", dismiss);
  }, []);
  function show(page: number, query = "") {
    go(page);
    setPanel("");
    setTerm("");
    setSearch(query);
  }
  const change = (v: string) => {
    if (local) setSearch(v);
    else {
      setTerm(v);
      setPanel(v ? "results" : "");
    }
  };
  return (
    <header
      className="workspace-header tools"
      ref={header}
      inert={challenge}
      onKeyDown={(e) => {
        if (e.key === "Escape") setPanel("");
      }}
    >
      <button
        className="mobile"
        aria-expanded={menu}
        aria-label="Navigation"
        onClick={() => setMenu(!menu)}
      >
        {menu ? <X /> : <Menu />}
      </button>
      <h1>{title}</h1>
      {offline && <small role="alert">Offline</small>}
      <div className="grow" />
      <div className="lookup">
        <div className="search">
          <input
            aria-label={"Search " + (local ? title : "workspace")}
            value={value}
            placeholder={title==="Visit queue" ? "Search patient, doctor or token" : title==="Patients" ? "Name, phone or #ID" : "Search here..."}
            onFocus={() => {
              if (!local && term) setPanel("results");
              else setPanel("");
            }}
            onChange={(e) => change(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && results.length)
                show(results[0].page, results[0].query);
            }}
          />
          {value ? (
            <button aria-label="Clear search" onClick={() => change("")}>
              <X />
            </button>
          ) : (
            <Search />
          )}
        </div>
        {panel === "results" && !local && (
          <div className="header-popup">
            {results.length ? (
              results.map((r: Row) => (
                <button
                  key={r.page + r.query}
                  onClick={() => show(r.page, r.query)}
                >
                  {r.name}
                  <small>{r.label}</small>
                </button>
              ))
            ) : (
              <p>No matching records</p>
            )}
          </div>
        )}
      </div>
      <button
        className="head-icon refresh"
        title="Refresh records"
        onClick={() => refresh().catch(() => {})}
      >
        <RefreshCw />
      </button>
      <ThemeButton theme={theme} />
      <button
        className={"head-icon " + (waiting + due ? "has-alert" : "")}
        title="Notifications"
        onClick={() => setPanel(panel === "alerts" ? "" : "alerts")}
      >
        <Bell />
      </button>
      <button
        title="Toggle assistant"
        className={"head-icon ai-icon " + (side ? "active" : "")}
        onClick={() => {
          setPanel("");
          toggle();
        }}
        aria-pressed={side}
      >
        <Sparkles />
      </button>
      <button
        className="account-link"
        title="Account settings"
        onClick={() => show(6)}
      >
        <i className="avatar">
          {user.name
            .split(" ")
            .map((s: string) => s[0])
            .slice(0, 2)
            .join("")}
        </i>
        <div>
          {user.name}
          <small>{user.role}</small>
        </div>
        <ChevronDown />
      </button>
      {panel === "alerts" && (
        <div className="header-popup alerts">
          <h3>Notifications</h3>
          <button
            onClick={() => {
              show(7);
              queue("Waiting");
            }}
          >
            Patients waiting <b>{waiting}</b>
          </button>
          {delayed > 0 && <button className="long-wait" onClick={()=>{
            show(7);
            queue("Long wait");
          }}>Waiting ≥ {prefs.waitAlert} min <b>{delayed}</b></button>}
          {user.role !== "Doctor" && (
            <button
              onClick={() => {
                show(4);
                scope("Open");
              }}
            >
              Follow-ups due or overdue <b>{due}</b>
            </button>
          )}
        </div>
      )}
    </header>
  );
}
