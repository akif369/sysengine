import { useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { MonitorPlay, RefreshCw, X } from "lucide-react";
import type { Row } from "./client";
import { queueActions } from "./workflow.mjs";

export const tokenText = (n: number) => String(n).padStart(3, "0");

export function longWait(visit: Row, minutes: number) {
  return minutes > 0 && visit.status === "Waiting" && visit.wait_minutes >= minutes;
}

export function inQueue(visit: Row, tab: string, minutes: number) {
  if (tab === "All") return !!queueActions[visit.status];
  if (tab === "Long wait") return longWait(visit, minutes);
  return tab === visit.status;
}

function TokenBoard({db, department, close, refresh, offline}: Row) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const board = ref.current;
    board.showModal();
    return () => board.close();
  }, []);
  const doctors = new Map<number, Row>(db.doctors.map((d:Row)=>[d.id,d]));
  const active = db.appointments
    .filter((a:Row)=>a.day===db.today && a.opd_token &&
      (!department || doctors.get(a.doctor)?.department === department))
    .sort((a:Row,b:Row)=>a.opd_token - b.opd_token);
  const serving = active.filter((a:Row)=>a.status==="In consultation");
  const waiting = active.filter((a:Row)=>a.status==="Waiting");
  return createPortal(
    <dialog ref={ref} className="token-board" aria-label="OPD token display"
      data-human="" onCancel={e=>{e.preventDefault();close();}}>
      <div className="board-title">
        <div>
          <h1>{db.hospital?.name || "City Hospital"}</h1>
          <p>{department || "All departments"} · {db.today.split("-").reverse().join("/")} · Updated {db.time} IST</p>
        </div>
        <button title="Refresh token display" onClick={()=>refresh().catch(()=>{})}><RefreshCw /></button>
        <button title="Close token display" onClick={close}><X /></button>
      </div>
      {offline && <p className="board-warning" role="alert">Offline. Token numbers may be out of date.</p>}
      <div className="board-columns">
        {([["In consultation",serving],["Waiting",waiting]] as const).map(([title,visits])=>
          <div key={title}>
            <h2>{title} <span>{visits.length}</span></h2>
            {visits.length===0 && <p>No tokens</p>}
            {visits.map((a:Row)=>{
              const doctor = doctors.get(a.doctor);
              return <div className="token-entry" key={a.id}>
                <b>{tokenText(a.opd_token)}</b>
                <div>Dr. {doctor?.name}<small>{doctor?.department}</small></div>
              </div>;
            })}
          </div>
        )}
      </div>
    </dialog>,document.body
  );
}

export function TokenDisplay(props: Row) {
  const [show,setShow] = useState(false);
  return <>
    <button className="board-open" data-human="" onClick={()=>setShow(true)}>
      <MonitorPlay />Token display
    </button>
    {show && <TokenBoard {...props} close={()=>setShow(false)} />}
  </>;
}
