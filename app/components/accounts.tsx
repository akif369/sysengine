import { useState, useEffect } from "react";
import { Hospital, Pencil, LogOut, UserPlus, ShieldCheck, Eye, EyeOff } from "lucide-react";
import { api, Row } from "../lib/client";
import { PreferencesPanel, ThemeButton, useTheme } from "./preferences";

export function Login({ refresh, theme }: { refresh: () => Promise<void>; theme: ReturnType<typeof useTheme> }) {
  const [demo, setDemo] = useState(false),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [visible, setVisible] = useState(false);
  useEffect(() => {
    api("config")
      .then((v) => setDemo(v.demo))
      .catch(() => setError("Unable to reach the server. Please reload."));
  }, []);
  return (
    <div className="login">
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          try {
            await api(
              "login",
              Object.fromEntries(new FormData(e.currentTarget)),
            );
            await refresh();
          } catch (e: any) {
            setError(e.message);
          } finally {
            setBusy(false);
          }
        }}
      >
        <div className="logo">
          <b />
          SysEngine
          <ThemeButton theme={theme} />
        </div>
        <div>
          <h2>Staff sign in</h2>
          <p>Hospital workspace · Front desk</p>
        </div>
        <label>
          Staff name
          <input
            required
            autoComplete="username"
            name="name"
            key={String(demo)}
            defaultValue={demo ? "Anika Rao" : ""}
          />
        </label>
        <label>
          Password
          <div className="secret">
            <input
              name="password"
              required
              autoComplete="current-password"
              type={visible ? "text" : "password"}
            />
            <button
              type="button"
              aria-label={visible ? "Hide password" : "Show password"}
              onClick={() => setVisible(!visible)}
            >
              {visible ? <EyeOff /> : <Eye />}
            </button>
          </div>
        </label>
        {error && <p role="alert">{error}</p>}
        <button className="primary" disabled={busy}>
          {busy ? "Signing in…" : "Sign in"}
        </button>
        {demo && (
          <div className="hint">
            Demo workspace · Fictional records only
            <small>
              Use Anika Rao with password <code>demo1234</code>
            </small>
          </div>
        )}
      </form>
    </div>
  );
}

export function Staff({ staff, user, refresh, reviewAccess, draft }: Row) {
  const [create, setCreate] = useState(false),
    [role, setRole] = useState("Receptionist"),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const [prefill, setPrefill] = useState<Row>();
  useEffect(() => {
    if (!draft || user.role !== "Admin") return;
    if (create) {
      setError(
        "An account draft is already open. Finish or cancel it before starting another.",
      );
      return;
    }
    setRole(draft.role || "Receptionist");
    setPrefill(draft);
    setCreate(true);
    setError("");
  }, [draft]);
  async function save(form: Row) {
    setBusy(true);
    setError("");
    try {
      await api("staff", form);
      setCreate(false);
      await refresh();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      {user.role === "Admin" && (
        <div className="staff-tools">
          <button
            className="primary"
            onClick={() => {
              setPrefill(undefined);
              setRole("Receptionist");
              setCreate(!create);
              setError("");
            }}
          >
            <UserPlus />
            {create ? "Cancel" : "Add staff"}
          </button>
          {create && (
            <form
              className="staff-fields"
              onSubmit={(e) => {
                e.preventDefault();
                save({
                  ...Object.fromEntries(new FormData(e.currentTarget)),
                  action: "create",
                });
              }}
            >
              <label>
                Staff name
                <input
                  name="name"
                  defaultValue={prefill?.name}
                  maxLength={100}
                  required
                  autoComplete="off"
                />
              </label>
              <label>
                Role
                <select
                  name="role"
                  value={role}
                  onChange={(e) => setRole(e.target.value)}
                >
                  {["Receptionist", "Doctor", "Admin"].map((r) => (
                    <option key={r}>{r}</option>
                  ))}
                </select>
              </label>
              {role === "Doctor" && (
                <label>
                  Department
                  <input
                    name="department"
                    defaultValue={prefill?.department}
                    maxLength={100}
                    required
                  />
                </label>
              )}
              <label>
                Initial password
                <input
                  name="password"
                  type="password"
                  placeholder="At least 15 characters"
                  required
                  minLength={15}
                  maxLength={128}
                  autoComplete="new-password"
                />
              </label>
              <label>
                Type CONFIRM to create this account
                <input
                  name="phrase"
                  autoComplete="off"
                  required
                  pattern="[Cc][Oo][Nn][Ff][Ii][Rr][Mm]"
                />
              </label>
              <button className="primary" disabled={busy}>
                Create account
              </button>
            </form>
          )}
          {error && <p role="alert">{error}</p>}
        </div>
      )}
      <div className="scroll">
        <table>
          <thead>
            <tr>
              <th>Name</th>
              <th>Role</th>
              <th>Access</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {staff.map((u: Row) => (
              <tr key={u.id}>
                <td>
                  {u.name}
                  <small>#{u.id}</small>
                </td>
                <td>{u.role}</td>
                <td>
                  <em className={"status " + (u.active ? "t3" : "t4")}>
                    {u.active ? "Active" : "Disabled"}
                  </em>
                </td>
                <td>
                  {user.role === "Admin" && user.id !== u.id && (
                    <button
                      disabled={busy}
                      onClick={async () => {
                        setBusy(true);
                        setError("");
                        try {
                          await reviewAccess("Access", {
                            id: u.id,
                            version: u.version,
                            active: !u.active,
                          });
                        } catch (e: any) {
                          setError(e.message);
                        } finally {
                          setBusy(false);
                        }
                      }}
                    >
                      {u.active ? "Disable" : "Enable"}
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!staff.length && <p className="pad">No matching staff</p>}
    </>
  );
}

function HospitalProfile({hospital, admin, review, saving}: Row) {
  const [editing, edit] = useState(false);
  const [error, setError] = useState("");
  return <div className="box hospital-profile pad">
    <div className="row">
      <h3><Hospital />Hospital profile</h3>
      {admin && !editing && <button className="link" onClick={()=>edit(true)}><Pencil />Edit hospital</button>}
    </div>
    {editing ? <form className="staff-fields" onSubmit={async (event)=>{
      event.preventDefault();
      setError("");
      try {
        await review("Hospital", {...Object.fromEntries(new FormData(event.currentTarget)),version:hospital.version});
      } catch(e) {
        setError(e instanceof Error ? e.message : "Could not review hospital details.");
      }
    }}>
      <label>Hospital name<input required maxLength={100} name="name" defaultValue={hospital.name}/></label>
      <label>Address (optional)<input maxLength={200} name="address" defaultValue={hospital.address}/></label>
      <label>Phone (optional)<input inputMode="tel" maxLength={20} name="phone" defaultValue={hospital.phone} placeholder="+91"/></label>
      <div className="row">
        <button type="button" disabled={saving} onClick={()=>{edit(false);setError("");}}>Cancel</button>
        <button className="primary" data-review-draft="" disabled={saving}>Review changes</button>
      </div>
      {error && <div role="alert">{error}</div>}
    </form> : <p>{[hospital.name,hospital.address,hospital.phone].filter(Boolean).join(" · ")}</p>}
    <small>These details appear on printed appointment and OPD slips.</small>
  </div>;
}

export function Account({ user, demo, audit, theme, settings, hospital, review, saving }: Row) {
  const [error, setError] = useState(""),
    [text, setText] = useState(""),
    [busy, setBusy] = useState(false);
  async function leave(method: string, data: Row = {}) {
    setBusy(true);
    try {
      await api(method, data);
      localStorage.setItem("crmLogout", String(Date.now()));
      location.reload();
    } catch (e: any) {
      setError(e.message);
      setBusy(false);
    }
  }
  return (
    <>
      <PreferencesPanel theme={theme} settings={settings} />
      {hospital && <HospitalProfile key={hospital.version} hospital={hospital} admin={user.role==="Admin"} review={review} saving={saving} />}
      <div className="box pad account-details">
        <div className="row">
          <h3>
            {user.name} · {user.role}
          </h3>
          <button onClick={() => leave("logout")} disabled={busy}>
            <LogOut />
            Sign out
          </button>
        </div>
        <p>
          Asia/Kolkata · {demo ? "Demo" : "Private"} workspace
        </p>
        <details>
          <summary>Change password</summary>
          <form
            className="staff-fields"
            onSubmit={(e) => {
              e.preventDefault();
              const data = Object.fromEntries(new FormData(e.currentTarget));
              if (data.replacement !== data.repeat) {
                setError("Passwords do not match");
                return;
              }
              leave("password", data);
            }}
          >
            <label>
              Current password
              <input
                name="password"
                required
                type="password"
                autoComplete="current-password"
              />
            </label>
            <label>
              New password
              <input
                name="replacement"
                minLength={15}
                maxLength={128}
                placeholder="At least 15 characters"
                required
                type="password"
                autoComplete="new-password"
              />
            </label>
            <label>
              Repeat new password
              <input
                name="repeat"
                required
                type="password"
                autoComplete="new-password"
              />
            </label>
            <button className="primary" disabled={busy}>
              Save and sign out all sessions
            </button>
          </form>
        </details>
        {error && <p role="alert">{error}</p>}
      </div>
      {user.role === "Admin" && (
        <div className="box">
          <div className="tools row">
            <h3>
              <ShieldCheck /> Recent activity
            </h3>
            <div className="search">
              <input
                aria-label="Filter activity"
                placeholder="Filter activity…"
                value={text}
                onChange={(e) => setText(e.target.value)}
              />
            </div>
          </div>
          <div className="scroll">
            <table>
              <thead>
                <tr>
                  <th>Time · IST</th>
                  <th>Staff</th>
                  <th>Action</th>
                  <th>Source</th>
                </tr>
              </thead>
              <tbody>
                {audit
                  .filter((r: Row) =>
                    Object.values(r)
                      .join(" ")
                      .toLowerCase()
                      .includes(text.toLowerCase()),
                  )
                  .map((r: Row, i: number) => (
                    <tr key={i}>
                      <td>
                        {new Date(r.created).toLocaleString("en-IN", {
                          timeZone: "Asia/Kolkata",
                          dateStyle: "medium",
                          timeStyle: "short",
                        })}
                      </td>
                      <td>{r.actor}</td>
                      <td>
                        {r.action} · #{r.record}
                      </td>
                      <td>{r.source}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </>
  );
}
