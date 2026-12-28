"use client";

import { useState } from "react";
import { STRATEGIES, type Profile } from "@/lib/decision/strategies";
import type { Command } from "@/lib/paper/commands";
import type { JournalRow, PaperAccount, PaperPerformance, PaperPosition, PaperState } from "@/lib/paper/snapshot";
import type { RiskConfig } from "@/lib/risk/config";
import { formatAge, formatPrice, formatTime, frac, NA, readable } from "./format";
import type { JsonState } from "./hooks";
import type { View } from "./types";
import { Metric, Notice, Section, Segmented, Skeleton, Tag, toneOf } from "./ui";

type Paper = JsonState<PaperState>;
/** The worker writes a heartbeat every minute. */
const WORKER_LATE_MS = 3 * 60_000;

const NOT_VALIDATED = "Strategies not validated: B, C, H, I, J and K lost money in backtests after costs, the others are not proven. Paper money only.";

const usd = (value: number | null, signed = false) => (value === null || !Number.isFinite(value) ? NA : `${value < 0 ? "−" : signed && value > 0 ? "+" : ""}${Math.abs(value).toFixed(2)} USDT`);
const quantity = (value: number) => Number(value.toPrecision(8)).toString();

function Unavailable({ state }: { state: { status: "loading" } | { status: "error"; error: string } }) {
  return state.status === "loading" ? <Skeleton lines={5} /> : <Notice tone="warn" role="status">Paper data unavailable: {state.error}</Notice>;
}

export function workerProblem(state: PaperState, now: number): string | null {
  if (state.heartbeat === null) return "The worker has not finished its first cycle.";
  return Math.max(now, state.now) - state.heartbeat > WORKER_LATE_MS ? `The worker stopped: last update ${formatAge(state.heartbeat, Math.max(now, state.now))}. Positions below are not being updated.` : null;
}

function BlockList({ state, account }: { state: PaperState; account: PaperAccount }) {
  const items = [...account.breakers.map((item) => `${readable(item.kind)}: ${item.detail}${item.until ? `, until ${formatTime(item.until)}` : ", until the operator clears it"}`), ...state.blocks.map(readable)];
  return items.length ? <ul className="reasons">{items.map((item) => <li key={item}>{item}</li>)}</ul> : <p className="hint">New entries allowed.</p>;
}

export function PaperOverview({ paper, now, onGo }: { paper: Paper; now: number; onGo: (view: View) => void }) {
  if (paper.status !== "ok") return <Section title="Paper account" id="paper" className="span-2"><Unavailable state={paper} /></Section>;
  const state = paper.data, problem = workerProblem(state, now), limits = state.config;
  return (
    <>
      <Section title="Paper account" id="paper" className="span-2" action={<button type="button" className="link" onClick={() => onGo("settings")}>Kill switch →</button>}>
        {problem && <Notice tone="neg" role="alert">{problem}</Notice>}
        <Notice tone="warn">{NOT_VALIDATED}</Notice>
        <div className="cards">
          {state.accounts.map((account) => (
            <article className="card" key={account.profile} aria-label={`Profile ${account.profile}`}>
              <div className="card-head">
                <h3>{account.profile} · {STRATEGIES[account.profile as Profile].name} <span className="quote">{frac(account.riskPerTrade, 2, false)} risk</span></h3>
                <Tag tone={problem ? "neg" : account.breakers.length || state.blocks.length ? "warn" : "pos"}>{problem ? "✕ Not running" : account.breakers.length || state.blocks.length ? "▲ Entries blocked" : "● Active"}</Tag>
              </div>
              <p className="hint">{STRATEGIES[account.profile as Profile].rule} {STRATEGIES[account.profile as Profile].evidence}</p>
              <dl className="metrics">
                <Metric label="Paper equity" value={usd(account.equity)} sub={`Started with ${usd(account.deposit)}`} />
                <Metric label="Open positions" value={account.positions} sub={`Open risk ${frac(account.openRisk, 2, false)}`} />
                <Metric label="Realized" value={usd(account.realized, true)} tone={toneOf(account.realized)} />
                <Metric label="Unrealized" value={usd(account.unrealized, true)} tone={toneOf(account.unrealized)} sub="After exit costs" />
                <Metric label="Loss today" value={frac(account.dailyLoss, 2, false)} sub={`Limit ${frac(limits.dailyLoss, 1, false)}`} />
                <Metric label="Drawdown" value={frac(account.drawdown, 2, false)} sub={`Limit ${frac(limits.drawdown, 1, false)}`} />
              </dl>
              {!problem && <BlockList state={state} account={account} />}
            </article>
          ))}
        </div>
      </Section>
      <Section title="Last scanner cycle · profile C" id="paper-cycle" className="span-2">
        {!state.scan ? <p className="hint">No cycle yet. Cycles run after each 15-minute candle.</p> : (
          <>
            <dl className="metrics metrics-4">
              <Metric label="Candle close" value={formatTime(state.scan.candleClose)} sub={formatAge(state.scan.finishedAt, Math.max(now, state.now))} />
              <Metric label="Regime" value={readable(state.scan.regime)} sub={state.scan.reason} />
              <Metric label="Scanned / failed" value={`${state.scan.scanned} / ${state.scan.failed}`} sub={`${(state.scan.durationMs / 1000).toFixed(1)}s`} />
              {state.universe.map((item) => <Metric key={item.market} label={`${readable(item.market)} universe`} value={`${item.eligible} eligible`} sub={`of ${item.checked} checked, ${item.day}`} />)}
            </dl>
            <p className="hint">First failed gate per instrument: {Object.entries(state.scan.outcome).sort((a, b) => b[1] - a[1]).map(([rule, count]) => `${readable(rule)} ${count}`).join(" · ")}</p>
          </>
        )}
      </Section>
    </>
  );
}

function PositionCard({ position }: { position: PaperPosition }) {
  const pending = position.qty === 0;
  return (
    <li className="card">
      <div className="card-head">
        <div className="card-title">
          <h3><span className="sym">{position.symbol}</span> <span className="quote">Profile {position.profile}</span></h3>
          <div className="tags">
            <Tag tone={position.side === "LONG" ? "pos" : "neg"}>{position.side === "LONG" ? "▲ LONG" : "▼ SHORT"}</Tag>
            <Tag tone={position.market === "spot" ? "neutral" : "info"}>{position.market === "spot" ? "SPOT" : `PERP ${position.leverage}×`}</Tag>
            <Tag tone={position.status === "NEEDS_REVIEW" ? "neg" : pending ? "info" : "neutral"}>{pending ? "Limit order working" : readable(position.status)}</Tag>
            {position.recovered && <Tag tone="warn" title="Part of this trade was rebuilt from candles after downtime">RECOVERED</Tag>}
          </div>
        </div>
        <div className="card-price"><span className={`big tone-${toneOf(position.unrealized) ?? "neutral"}`}>{pending ? NA : usd(position.unrealized, true)}</span><span className="hint">Paper P&amp;L</span></div>
      </div>
      <p className="card-setup">{readable(position.setup)}</p>
      <dl className="metrics">
        <Metric label={pending ? "Limit" : "Entry"} value={formatPrice(position.entry ?? position.limit)} />
        <Metric label="Last mark" value={formatPrice(position.mark)} sub={formatTime(position.markAt)} />
        <Metric label="Stop" value={formatPrice(position.stop)} />
        <Metric label="Target" value={formatPrice(position.target)} />
        <Metric label="Quantity" value={quantity(pending ? position.orderQty : position.qty)} sub={position.orderStatus === "WORKING" && !pending ? `of ${quantity(position.orderQty)} ordered` : undefined} />
        <Metric label="Notional" value={usd(position.notional)} />
        <Metric label="Risk at stop" value={usd(position.risk)} />
        <Metric label="Fees" value={usd(position.fees)} />
        {position.market === "futures" && <Metric label="Margin" value={usd(position.margin)} />}
        {position.market === "futures" && <Metric label="Liquidation (est.)" value={formatPrice(position.liquidation)} />}
        {position.market === "futures" && <Metric label="Funding" value={usd(position.funding, true)} />}
      </dl>
    </li>
  );
}

export function PositionsView({ paper, now }: { paper: Paper; now: number }) {
  if (paper.status !== "ok") return <Section title="Open positions" id="positions"><Unavailable state={paper} /></Section>;
  const problem = workerProblem(paper.data, now);
  return (
    <Section title={`Open paper positions · ${paper.data.positions.length}`} id="positions">
      {problem && <Notice tone="neg" role="alert">{problem}</Notice>}
      {paper.data.positions.length === 0 ? <p className="hint">No open positions or working orders.</p> : <ul className="cards">{paper.data.positions.map((position) => <PositionCard key={position.id} position={position} />)}</ul>}
      <p className="hint">Prices move once a minute, from finished 1-minute candles.</p>
    </Section>
  );
}

const LINE = ["var(--blue)", "var(--amber)", "var(--green)", "var(--red)", "var(--text)", "var(--muted)"];
const DASH = [undefined, "6 3", "2 3", "10 3", "8 3 2 3", "1 4", "12 4 2 4", "3 6", "6 2 1 2", "1 2"];

function EquityChart({ profiles }: { profiles: PaperPerformance["profiles"] }) {
  const points = profiles.flatMap((profile) => profile.curve);
  if (points.length < 2) return <p className="hint">The equity chart starts after a few minutes of data.</p>;
  const times = points.map(([time]) => time), values = points.map(([, value]) => value);
  const [t0, t1] = [Math.min(...times), Math.max(...times)];
  const pad = Math.max(0.5, (Math.max(...values) - Math.min(...values)) * 0.05);
  const [low, high] = [Math.min(...values) - pad, Math.max(...values) + pad];
  const x = (time: number) => ((time - t0) / Math.max(1, t1 - t0)) * 600, y = (value: number) => 180 - ((value - low) / (high - low)) * 180;
  return (
    <figure className="equity">
      <svg viewBox="0 0 600 180" preserveAspectRatio="none" role="img" aria-label={`Paper equity per profile. ${profiles.map((profile) => `${profile.profile}: ${usd(profile.curve.at(-1)?.[1] ?? null)}`).join(", ")}`}>
        {profiles.map((profile, i) => <polyline key={profile.profile} fill="none" stroke={LINE[i % LINE.length]} strokeDasharray={DASH[i]} strokeWidth="2" vectorEffect="non-scaling-stroke" points={profile.curve.map(([time, value]) => `${x(time).toFixed(1)},${y(value).toFixed(1)}`).join(" ")} />)}
      </svg>
      <figcaption className="hint">
        {usd(low)} to {usd(high)} · {formatTime(t0)} to {formatTime(t1)}
        <span className="legend">{profiles.map((profile, i) => <span key={profile.profile}><svg width="24" height="8" aria-hidden="true"><line x1="0" x2="24" y1="4" y2="4" stroke={LINE[i % LINE.length]} strokeDasharray={DASH[i]} strokeWidth="2" /></svg> {profile.profile}</span>)}</span>
      </figcaption>
    </figure>
  );
}

export function PerformanceView({ result }: { result: JsonState<PaperPerformance> }) {
  if (result.status !== "ok") return <Section title="Paper results" id="performance"><Unavailable state={result} /></Section>;
  const { profiles } = result.data;
  const least = Math.min(...profiles.map((profile) => profile.trades));
  const rows: Array<[string, (profile: PaperPerformance["profiles"][number]) => string]> = [
    ["Closed trades", (p) => String(p.trades)], ["Net result", (p) => usd(p.net, true)], ["Win rate", (p) => frac(p.winRate, 1, false)], ["Average R", (p) => (p.averageR === null ? NA : p.averageR.toFixed(2))],
    ["Profit factor", (p) => (p.profitFactor === null ? NA : p.profitFactor.toFixed(2))], ["Max drawdown", (p) => frac(p.maxDrawdown, 2, false)], ["Fees paid", (p) => usd(p.fees)], ["Funding", (p) => usd(p.funding, true)], ["Recovered trades", (p) => String(p.recovered)],
  ];
  return (
    <Section title="Paper results after costs" id="performance">
      <Notice tone="warn">{NOT_VALIDATED}</Notice>
      {least < 200 && <Notice tone="info">{least} closed trades. The plan asks for at least 200 trades over 8–12 weeks before drawing conclusions.</Notice>}
      <EquityChart profiles={profiles} />
      <div className="table-wrap">
        <table className="table">
          <thead><tr><th scope="col">Strategy</th>{rows.map(([label]) => <th scope="col" key={label}>{label}</th>)}</tr></thead>
          <tbody>{profiles.map((profile) => <tr key={profile.profile}><th scope="row">{profile.profile} · {STRATEGIES[profile.profile as Profile].name}</th>{rows.map(([label, value]) => <td className="num" key={label}>{value(profile)}</td>)}</tr>)}</tbody>
        </table>
      </div>
      <p className="hint">Each profile is its own strategy with its own 400 USDT. The best of eleven is partly luck. R is the net result divided by the risk at entry.</p>
    </Section>
  );
}

export function JournalView({ result }: { result: JsonState<{ rows: JournalRow[] }> }) {
  const [filter, setFilter] = useState<"all" | "entered" | "rejected">("all");
  if (result.status !== "ok") return <Section title="Signals and decisions" id="journal"><Unavailable state={result} /></Section>;
  const rows = result.data.rows.filter((row) => filter === "all" || (row.action === "ENTER") === (filter === "entered"));
  return (
    <Section title="Signals and decisions" id="journal" action={<a className="link inline-link" href="/api/paper/journal?format=csv" download>CSV</a>}>
      <Segmented label="Filter" value={filter} onChange={setFilter} options={[{ value: "all", label: "All" }, { value: "entered", label: "Entered" }, { value: "rejected", label: "Rejected" }]} />
      {rows.length === 0 ? <p className="hint">{result.data.rows.length ? "No rows match this filter." : "No signal with a trade plan yet."}</p> : (
        <ul className="rows journal-rows">
          {rows.map((row) => (
            <li className="row static" key={`${row.signalId}:${row.profile}`}>
              <span className="row-main">
                <strong>{row.key.split(":").at(-1)} {row.side}{row.profile ? ` · ${row.profile}` : ""}</strong>
                <span className="row-sub">{formatTime(row.candleClose)} · {readable(row.setup)}</span>
                <span className="row-sub">{row.action === "ENTER" ? `Entered${row.exitReason ? `, ended by ${readable(row.exitReason).toLowerCase()}` : ""}` : row.action === "NO_QUOTE" ? "Not traded: no order book quote" : `Not traded: ${row.failed.map(readable).join(", ")}`}</span>
              </span>
              <span className="row-end">{row.net !== null && <span className={`tone-${toneOf(row.net) ?? "neutral"}`}>{usd(row.net, true)}</span>}{row.r !== null && <span className="hint">{row.r.toFixed(2)}R</span>}</span>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

const ACTIONS: Array<{ command: Command; label: string; effect: string }> = [
  { command: "KILL", label: "Block new entries", effect: "Stops new paper entries and cancels working orders for every profile. Open positions keep their stops and targets." },
  { command: "CLOSE_ALL", label: "Close everything", effect: "Closes every paper position at the current book price and blocks new entries." },
  { command: "RESUME", label: "Resume entries", effect: "Clears the kill switch, restart-loop and accounting blocks. A block whose cause remains returns within a minute." },
  { command: "RESET_DRAWDOWN", label: "Reset drawdown halt", effect: "Accepts the drawdown: the peak restarts at current equity and entries resume." },
];

/** Numeric settings as [path, value], e.g. ["profiles.A.riskPerTrade", 0.005]. Capital is fixed once accounts exist. */
function numbers(config: object, prefix = ""): Array<[string, number]> {
  return Object.entries(config).flatMap(([name, value]) => name === "capital" ? [] : typeof value === "number" ? [[`${prefix}${name}`, value] as [string, number]] : value && typeof value === "object" ? numbers(value, `${prefix}${name}.`) : []);
}

export function OperatorView({ paper, onDone }: { paper: Paper; onDone: () => void }) {
  // Memory only: never written to storage, gone on reload.
  const [token, setToken] = useState("");
  const [pending, setPending] = useState<{ command: Command; label: string; effect: string; params?: object } | null>(null);
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<{ tone: "info" | "neg"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  if (paper.status !== "ok") return <Section title="Paper trading" id="operator"><Unavailable state={paper} /></Section>;
  const { config, configVersion, commands, positions, events } = paper.data;

  const send = async () => {
    if (!pending) return;
    setBusy(true);
    setMessage(null);
    try {
      const response = await fetch("/api/paper", { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${token}` }, body: JSON.stringify({ command: pending.command, params: pending.params ?? {} }) });
      const payload = await response.json().catch(() => ({})) as { error?: string };
      if (!response.ok) throw new Error(payload.error ?? `HTTP ${response.status}`);
      setMessage({ tone: "info", text: `${pending.label}: queued. The worker runs it within seconds; the result appears under Recent commands.` });
      setPending(null);
      setEdits({});
      setTimeout(onDone, 3_000);
    } catch (error) { setMessage({ tone: "neg", text: `${pending.label} failed: ${error instanceof Error ? error.message : "no connection"}` }); }
    finally { setBusy(false); }
  };
  const editConfig = () => {
    const next = structuredClone(config) as RiskConfig;
    const changes: string[] = [];
    for (const [path, value] of numbers(config)) {
      const text = edits[path];
      if (text === undefined || text.trim() === "" || Number(text) === value) continue;
      const names = path.split("."), last = names.pop()!;
      (names.reduce<Record<string, unknown>>((node, name) => node[name] as Record<string, unknown>, next as unknown as Record<string, unknown>))[last] = Number(text);
      changes.push(`${path} ${value} → ${text}`);
    }
    if (changes.length === 0) return setMessage({ tone: "neg", text: "No setting was changed." });
    setPending({ command: "SET_CONFIG", label: "Save risk settings", effect: `Applies to new entries: ${changes.join("; ")}.`, params: { config: next } });
  };
  const review = positions.filter((position) => position.status === "NEEDS_REVIEW");

  return (
    <>
      <Section title="Paper trading controls" id="operator">
        <label className="field">Operator token<input type="password" autoComplete="off" value={token} onChange={(event) => setToken(event.target.value)} /></label>
        <div className="action-row">
          {ACTIONS.map((action) => <button type="button" className="btn" key={action.command} onClick={() => { setPending(action); setMessage(null); }}>{action.label}</button>)}
          {review.map((position) => <button type="button" className="btn" key={position.id} onClick={() => setPending({ command: "SKIP_GAP", label: `Accept gap on ${position.symbol} ${position.profile}`, effect: "Price history is missing, so a stop or target may have been hit unseen. Accepting continues the position from now and marks it recovered.", params: { id: position.id } })}>Accept gap: {position.symbol} {position.profile}</button>)}
        </div>
        {pending && (
          <div className="notice notice-warn" role="alertdialog" aria-label={`Confirm: ${pending.label}`}>
            <p>{pending.effect}</p>
            <div className="action-row">
              <button type="button" className="btn btn-primary" disabled={busy || token === ""} onClick={send}>Confirm: {pending.label}</button>
              <button type="button" className="btn-ghost" onClick={() => setPending(null)}>Cancel</button>
            </div>
            {token === "" && <p className="hint">Enter the operator token first.</p>}
          </div>
        )}
        {message && <Notice tone={message.tone} role="status">{message.text}</Notice>}
        <h3 className="sub-title">Recent commands</h3>
        {commands.length === 0 ? <p className="hint">None yet.</p> : <ul className="rows">{commands.map((item) => <li key={item.id} className="row static stack"><span className="row-main"><strong>{readable(item.command)}</strong><span className="row-sub">{formatTime(item.createdAt)} · {item.doneAt ? item.result : "waiting for the worker"}</span></span></li>)}</ul>}
      </Section>
      <Section title={`Risk settings · version ${configVersion}`} id="risk-settings">
        <p className="hint">Fractions: 0.0075 is 0.75%. The server rejects values outside its safety limits; leverage never exceeds 2. Capital is fixed at {config.capital.spot} spot + {config.capital.futures} futures USDT per profile.</p>
        <details className="filter-more">
          <summary>Edit settings</summary>
          <p className="hint">Some values are fixed by a strategy and ignore edits: {Object.entries(STRATEGIES).map(([profile, item]) => `${profile}: ${Object.keys(item.fixed).map(readable).join(", ")}`).join(" · ")}.</p>
          <div className="field-row">{numbers(config).map(([path, value]) => <label className="field" key={path}>{readable(path.replaceAll(".", " "))}<input inputMode="decimal" value={edits[path] ?? String(value)} onChange={(event) => setEdits((current) => ({ ...current, [path]: event.target.value }))} /></label>)}</div>
          <button type="button" className="btn" onClick={editConfig}>Review changes</button>
        </details>
      </Section>
      <Section title="Worker log" id="worker-log">
        <ul className="mono-list">{events.map((item) => <li key={item.id}>{formatTime(item.time)} {item.code} {item.detail}</li>)}</ul>
      </Section>
    </>
  );
}
