"use client";

import { useState } from "react";
import type { Review, Reviews } from "@/lib/paper/review";
import { formatPrice, formatTime, frac, readable } from "./format";
import type { JsonState } from "./hooks";
import { Metric, Notice, Section, Skeleton, Tag } from "./ui";

const usd = (value: number) => `${value < 0 ? "−" : value > 0 ? "+" : ""}${Math.abs(value).toFixed(2)} USDT`;

function CopyButton({ data }: { data: Reviews }) {
  const [state, setState] = useState<"idle" | "done" | "failed">("idle");
  const copy = () => navigator.clipboard.writeText(JSON.stringify({ today: data.today, reviews: data.reviews.slice(0, 7), sniper: data.sniper })).then(() => setState("done"), () => setState("failed"));
  return (
    <>
      <button type="button" className="btn" onClick={copy}>Copy report</button>
      <p className="hint" role="status">{state === "done" ? "Copied. Paste it into the Claude chat." : state === "failed" ? "The browser blocked copying." : "Today and the last 7 days, ready to paste into a chat."}</p>
    </>
  );
}

function Day({ review, title }: { review: Review; title: string }) {
  const { profiles, trades, rejected, problems, sniper } = review;
  return (
    <Section title={title} id={`review-${review.day}`} className="span-2">
      {review.attention.length === 0 ? <p className="hint">Nothing needs attention.</p> : <ul className="reasons">{review.attention.map((text) => <li key={text}>{text}</li>)}</ul>}
      <div className="table-wrap">
        <table className="table">
          <thead><tr>{["Strategy", "Equity", "Day", "Since start", "Opened", "Closed", "Closed result", "Open now"].map((label) => <th scope="col" key={label}>{label}</th>)}</tr></thead>
          <tbody>{profiles.map((item) => (
            <tr key={item.profile}><th scope="row">{item.profile} · {item.name}</th><td className="num">{item.equity.toFixed(2)} USDT</td><td className="num">{frac(item.change, 2)}</td><td className="num">{frac(item.total, 2)}</td><td className="num">{item.opened}</td><td className="num">{item.closed}</td><td className="num">{usd(item.net)}</td><td className="num">{item.open}</td></tr>
          ))}</tbody>
        </table>
      </div>
      <p className="hint">Worker running {frac(review.uptime, 0, false)} of the time.
        {trades.length > 0 && ` Largest closed trades: ${trades.slice(0, 5).map((trade) => `${trade.profile} ${trade.symbol} ${usd(trade.net)}`).join(", ")}.`}
        {rejected.length > 0 && ` Most common refusals: ${rejected.slice(0, 5).map((item) => `${item.profile} ${readable(item.rule)} ${item.count}`).join(", ")}.`}
        {problems.length > 0 && ` Warnings: ${problems.slice(0, 5).map((item) => `${readable(item.code)} ${item.count}`).join(", ")}.`}
      </p>
      <p className="hint">Sniper: {sniper.coins} coins recorded, inflow found in {sniper.targets.join(", ") || "none"}.
        {sniper.risers.length > 0 && ` Biggest risers: ${sniper.risers.map((row) => `${row.symbol} ${frac(row.change, 0)} (${row.target ? "flagged" : "not flagged"})`).join(", ")}.`}
      </p>
    </Section>
  );
}

export function ReviewView({ result }: { result: JsonState<Reviews> }) {
  if (result.status !== "ok") return <Section title="Daily review" id="review">{result.status === "loading" ? <Skeleton lines={5} /> : <Notice tone="warn" role="status">Review unavailable: {result.error}</Notice>}</Section>;
  const { reviews, today, sniper } = result.data;
  return (
    <div className="view-grid">
      <Section title="Report" id="review" className="span-2">
        <p>The app writes a review of each day by itself, a few minutes after 00:00 UTC (07:00 in Jakarta).</p>
        <CopyButton data={result.data} />
      </Section>
      <Section title="Sniper · last scan" id="sniper" className="span-2">
        {!sniper ? <p className="hint">No scan yet. The first one takes a few minutes after a start.</p> : (
          <>
            <dl className="metrics">
              <Metric label="Scanned" value={formatTime(sniper.time)} />
              <Metric label="Coins / failed" value={`${sniper.scanned} / ${sniper.failed}`} />
              <Metric label="Targets now" value={sniper.targets.length} sub={sniper.targets.join(", ") || "No coin meets all conditions"} />
            </dl>
            <div className="table-wrap">
              <table className="table">
                <thead><tr>{["Highest inflow", "Net buying", "7 days", "Range", "Price"].map((label) => <th scope="col" key={label}>{label}</th>)}</tr></thead>
                <tbody>{sniper.top.map((row) => <tr key={row.symbol}><th scope="row">{row.symbol} {sniper.targets.includes(row.symbol) && <Tag tone="pos">● Target</Tag>}</th><td className="num">{row.flow.toFixed(2)}×</td><td className="num">{frac(row.move, 1)}</td><td className="num">{row.range.toFixed(2)}×</td><td className="num">{formatPrice(row.price)}</td></tr>)}</tbody>
              </table>
            </div>
            <p className="hint">A target needs net buying of at least 0.60×, a 7-day change within 10%, and a 14-day range from 1.05× to 1.35×. Net buying is counted over 72 hours in normal days of volume.</p>
          </>
        )}
      </Section>
      <Day review={today} title="Today so far" />
      {reviews.map((review) => <Day key={review.day} review={review} title={review.day} />)}
    </div>
  );
}
