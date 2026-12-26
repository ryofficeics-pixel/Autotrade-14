import { stepEntry, stepExit, type Side } from "../execution/fill";
import { liquidationPrice } from "../execution/futures";
import type { MinuteBar } from "../market/minute-bars";
import type { Instrument } from "../market/types";
import type { RiskConfig } from "../risk/config";
import type { RiskResult } from "../risk/evaluate";
import { all, one, run, transaction, type Db } from "../store/db";
import { fromUnits, toStep, toUnits } from "../units";
import { balances, post, type Wallet } from "./ledger";

/**
 * Paper trading engine. Time and prices are arguments, so live trading, downtime recovery and the portfolio backtest run
 * the same code; only the database handle differs. No function here talks to an exchange.
 */
export type PositionStatus = "PENDING" | "OPEN" | "CLOSED" | "LIQUIDATED" | "CANCELLED" | "NEEDS_REVIEW";
export type ExitReason = "STOP" | "TARGET" | "LIQUIDATION" | "TIME" | "OPERATOR" | "SIGNAL";

export interface Position {
  id: number; profile: string; decision_id: number | null; key: string; market: Wallet; instrument: string; side: Side; setup: string;
  order_type: "MARKET" | "LIMIT"; order_status: "WORKING" | "FILLED" | "CANCELLED" | "EXPIRED"; order_qty: string; limit_price: number; order_expires_at: number;
  reserved: number; status: PositionStatus; qty: string; entry: number | null; stop: number; target: number; leverage: number;
  /** Units: spot purchase value, or the isolated margin. */
  cost: number;
  liquidation: number | null; fee_rate: number; maker_rate: number; slippage: number; planned_risk: number; actual_risk: number; max_hold_ms: number;
  created_at: number; opened_at: number | null; closed_at: number | null; cursor: number; mark: number; exit_price: number | null; exit_reason: ExitReason | string | null;
  pnl: number; fees: number; funding: number; recovered: number;
}

/** Share of a bar's volume one order may take. */
export const MAX_PARTICIPATION = 0.1;
/** Partial fills round separately; 0.000001 USDT covers that. */
const ROUNDING_RESERVE = 100;
const sign = (side: Side) => (side === "LONG" ? 1 : -1);
export const utcDay = (time: number) => new Date(time).toISOString().slice(0, 10);

const COLUMNS = ["profile", "decision_id", "key", "market", "instrument", "side", "setup", "order_type", "order_status", "order_qty", "limit_price", "order_expires_at", "reserved", "status", "qty", "entry", "stop", "target", "leverage", "cost", "liquidation", "fee_rate", "maker_rate", "slippage", "planned_risk", "actual_risk", "max_hold_ms", "created_at", "opened_at", "closed_at", "cursor", "mark", "exit_price", "exit_reason", "pnl", "fees", "funding", "recovered"] as const;

function save(db: Db, position: Position): void {
  run(db, `UPDATE positions SET ${COLUMNS.map((column) => `${column} = ?`).join(", ")} WHERE id = ?`, ...COLUMNS.map((column) => position[column]), position.id);
}

export function openAccount(db: Db, profile: string, config: RiskConfig, now: number): void {
  transaction(db, () => {
    if (one(db, "SELECT profile FROM accounts WHERE profile = ?", profile)) return;
    const spot = toUnits(config.capital.spot), futures = toUnits(config.capital.futures);
    run(db, "INSERT INTO accounts VALUES (?, ?, ?, ?, ?, ?, ?)", profile, now, spot + futures, spot + futures, utcDay(now), spot + futures, now);
    post(db, profile, "DEPOSIT", now, { "spot:cash": spot, "futures:cash": futures, capital: -(spot + futures) });
    run(db, "INSERT INTO equity VALUES (?, ?, ?)", profile, now, spot + futures);
  });
}

/** The few live rows come from the status index; filtering by profile in SQL makes SQLite read all of its history instead. */
export function livePositions(db: Db, profile?: string): Position[] {
  const live = all<Position>(db, "SELECT * FROM positions WHERE status IN ('PENDING','OPEN','NEEDS_REVIEW') ORDER BY id");
  return profile ? live.filter((position) => position.profile === profile) : live;
}

/** USDT value if closed now, after exit costs. */
function positionValue(position: Position): number {
  const qty = Number(position.qty);
  if (qty === 0) return 0;
  const exit = position.mark * (1 - sign(position.side) * position.slippage);
  const fee = qty * exit * position.fee_rate;
  if (position.market === "spot") return qty * exit - fee;
  // Isolated margin: the loss cannot exceed what was posted.
  return Math.max(0, fromUnits(position.cost) + sign(position.side) * (exit - position.entry!) * qty - fee);
}

export function walletEquity(db: Db, profile: string, wallet: Wallet): { equity: number; cash: number } {
  const balance = balances(db, profile);
  const held = livePositions(db, profile).filter((position) => position.market === wallet).reduce((sum, position) => sum + positionValue(position), 0);
  return { equity: fromUnits(balance[`${wallet}:cash`] + balance[`${wallet}:reserved`]) + held, cash: fromUnits(balance[`${wallet}:cash`]) };
}

export const accountEquity = (db: Db, profile: string): number => walletEquity(db, profile, "spot").equity + walletEquity(db, profile, "futures").equity;

export interface SubmitInput {
  profile: string; decisionId: number | null; key: string; instrument: Instrument; side: Side; setup: string; type: "MARKET" | "LIMIT";
  risk: RiskResult; feeRate: number; makerRate: number; slippage: number; config: RiskConfig; now: number;
  /** Execution price of a MARKET order, slippage included. */
  price?: number;
  /** Opening time of the first bar to evaluate. */
  cursor: number;
}

export function submit(db: Db, input: SubmitInput): Position {
  const { risk, config, now, type } = input;
  if (!risk.ok || risk.qty <= 0) throw new Error("Refusing an entry the risk engine did not approve");
  return transaction(db, () => {
    const market: Wallet = input.instrument.marketType === "SPOT" ? "spot" : "futures";
    if (market === "spot" && (input.side !== "LONG" || risk.leverage !== 1)) throw new Error("Spot positions are long and unleveraged");
    const reference = type === "MARKET" ? input.price! : risk.entry;
    const levels = { side: input.side, stop: risk.stop, target: risk.target };
    if (!(reference > 0) || stepEntry({ ...levels, type: "MARKET", price: reference }, { open: reference, high: reference, low: reference }).status !== "FILL") throw new Error("Entry price is beyond the stop or target");
    const value = risk.qty * reference;
    const reserved = toUnits(value / risk.leverage) + toUnits(value * input.feeRate) + ROUNDING_RESERVE;
    const position: Position = {
      id: 0, profile: input.profile, decision_id: input.decisionId, key: input.key, market, instrument: JSON.stringify(input.instrument), side: input.side, setup: input.setup,
      order_type: type, order_status: "WORKING", order_qty: String(risk.qty), limit_price: reference, order_expires_at: now + config.orderExpiryHours * 3_600_000,
      reserved, status: "PENDING", qty: "0", entry: null, stop: risk.stop, target: risk.target, leverage: risk.leverage, cost: 0, liquidation: null,
      fee_rate: input.feeRate, maker_rate: input.makerRate, slippage: input.slippage, planned_risk: toUnits(risk.plannedRisk), actual_risk: toUnits(risk.actualRisk),
      max_hold_ms: config.maxHoldHours * 3_600_000, created_at: now, opened_at: null, closed_at: null, cursor: input.cursor, mark: reference,
      exit_price: null, exit_reason: null, pnl: 0, fees: 0, funding: 0, recovered: 0,
    };
    position.id = Number(run(db, `INSERT INTO positions (${COLUMNS.join(", ")}) VALUES (${COLUMNS.map(() => "?").join(", ")})`, ...COLUMNS.map((column) => position[column])).lastInsertRowid);
    post(db, input.profile, "RESERVE", now, { [`${market}:cash`]: -reserved, [`${market}:reserved`]: reserved }, position.id);
    if (balances(db, input.profile)[`${market}:cash`] < 0) throw new Error("Not enough cash for the order");
    if (type === "MARKET") fillEntry(db, position, risk.qty, reference, false, now, false, config.maintenanceMargin);
    save(db, position);
    return position;
  });
}

function fillEntry(db: Db, position: Position, qty: number, price: number, maker: boolean, time: number, recovered: boolean, maintenance: number): void {
  const wallet = position.market;
  const value = qty * price;
  const cost = toUnits(value / position.leverage);
  const fee = toUnits(value * (maker ? position.maker_rate : position.fee_rate));
  const before = Number(position.qty), orderQty = Number(position.order_qty);
  const total = Number((before + qty).toPrecision(15));
  const complete = total >= orderQty;
  // The final fill also returns what the cheaper maker fee left over.
  const release = complete ? position.reserved : Math.min(position.reserved, cost + fee);
  if (cost + fee > release) throw new Error("Fill costs more than was reserved");
  post(db, position.profile, "ENTRY", time, { [`${wallet}:reserved`]: -release, [`${wallet}:cash`]: release - cost - fee, [`${wallet}:position`]: cost, fees: fee }, position.id);
  run(db, "INSERT INTO fills (position_id, kind, qty, price, fee, maker, time, recovered) VALUES (?, 'ENTRY', ?, ?, ?, ?, ?, ?)", position.id, String(qty), price, fee, maker ? 1 : 0, time, recovered ? 1 : 0);
  position.entry = before === 0 ? price : (position.entry! * before + price * qty) / total;
  position.qty = String(total);
  position.cost += cost;
  position.fees += fee;
  position.reserved -= release;
  position.status = "OPEN";
  position.opened_at ??= time;
  position.mark = price;
  if (complete) position.order_status = "FILLED";
  if (recovered) position.recovered = 1;
  setLiquidation(position, maintenance);
}

function setLiquidation(position: Position, maintenance: number): void {
  position.liquidation = position.market === "futures" ? liquidationPrice(position.side, position.entry!, fromUnits(position.cost) / Number(position.qty), maintenance) : null;
}

function endOrder(db: Db, position: Position, status: "CANCELLED" | "EXPIRED", reason: string, time: number): void {
  if (position.order_status !== "WORKING") return;
  post(db, position.profile, status, time, { [`${position.market}:reserved`]: -position.reserved, [`${position.market}:cash`]: position.reserved }, position.id);
  position.reserved = 0;
  position.order_status = status;
  if (position.status === "PENDING") { position.status = "CANCELLED"; position.closed_at = time; position.exit_reason = reason; }
}

/** `level` excludes slippage. A liquidation forfeits the whole margin. */
function close(db: Db, position: Position, level: number, reason: ExitReason, time: number, recovered: boolean): void {
  endOrder(db, position, "CANCELLED", "position closed", time);
  const wallet = position.market, qty = Number(position.qty);
  const price = reason === "LIQUIDATION" ? level : level * (1 - sign(position.side) * position.slippage);
  let fee = toUnits(qty * price * position.fee_rate);
  let proceeds = wallet === "spot" ? toUnits(qty * price) : position.cost + toUnits(sign(position.side) * (price - position.entry!) * qty);
  if (wallet === "futures" && (reason === "LIQUIDATION" || proceeds - fee <= 0)) { proceeds = 0; fee = 0; reason = "LIQUIDATION"; }
  const pnl = proceeds - position.cost;
  post(db, position.profile, "EXIT", time, { [`${wallet}:position`]: -position.cost, [`${wallet}:cash`]: proceeds - fee, fees: fee, pnl: -pnl }, position.id);
  run(db, "INSERT INTO fills (position_id, kind, qty, price, fee, maker, time, recovered) VALUES (?, 'EXIT', ?, ?, ?, 0, ?, ?)", position.id, position.qty, price, fee, time, recovered ? 1 : 0);
  Object.assign(position, { qty: "0", cost: 0, pnl: position.pnl + pnl, fees: position.fees + fee, status: reason === "LIQUIDATION" ? "LIQUIDATED" : "CLOSED", closed_at: time, exit_price: price, exit_reason: reason, mark: level, liquidation: null });
  if (recovered) position.recovered = 1;
}

/**
 * Apply consecutive final bars to one order/position. `partialFirst`: the first bar was already running when the entry was
 * made, so only its close is used. `recovered` marks fills taken from bars older than a live loop would see.
 */
export function advance(db: Db, id: number, bars: MinuteBar[], options: { barMs: number; maintenance: number; recovered?: (time: number) => boolean }): Position {
  return transaction(db, () => {
    const position = one<Position>(db, "SELECT * FROM positions WHERE id = ?", id)!;
    const instrument = JSON.parse(position.instrument) as Instrument;
    for (const item of bars) {
      if (position.status !== "PENDING" && position.status !== "OPEN") break;
      const { mark, funding } = item;
      if (item.bar.openTime !== position.cursor) throw new Error(`Position ${id} expected the bar at ${position.cursor}, got ${item.bar.openTime}`);
      const start = position.opened_at ?? position.created_at;
      // Entered while this bar was running: its open, high and low may predate the entry.
      const bar = item.bar.openTime < start && position.order_type === "MARKET" ? { ...item.bar, open: item.bar.close, high: item.bar.close, low: item.bar.close } : item.bar;
      const markBar = mark && bar !== item.bar ? { ...mark, open: mark.close, high: mark.close, low: mark.close } : mark;
      const time = item.bar.closeTime;
      const recovered = options.recovered?.(time) ?? false;
      position.cursor += options.barMs;

      if (position.status === "OPEN" && funding !== null && position.market === "futures" && position.opened_at! < item.bar.openTime) {
        const amount = toUnits(-sign(position.side) * Number(position.qty) * (mark?.open ?? item.bar.open) * funding);
        // Never take more than the posted margin; the liquidation check below ends the position.
        const applied = Math.max(amount, -position.cost);
        post(db, position.profile, "FUNDING", item.bar.openTime, { "futures:position": applied, funding: -applied }, position.id);
        position.cost += applied;
        position.funding += applied;
        setLiquidation(position, options.maintenance);
      }

      let filledNow = false;
      if (position.order_status === "WORKING") {
        if (item.bar.openTime >= position.order_expires_at) endOrder(db, position, "EXPIRED", "order expired", item.bar.openTime);
        else {
          const step = stepEntry({ type: "LIMIT", price: position.limit_price, side: position.side, stop: position.stop, target: position.target }, bar);
          if (step.status === "CANCEL") endOrder(db, position, "CANCELLED", step.reason, item.bar.openTime);
          else if (step.status === "FILL") {
            const left = Number(position.order_qty) - Number(position.qty);
            const available = toStep(bar.volume * MAX_PARTICIPATION, instrument.stepSize!, "down");
            const qty = available >= left ? Number(left.toPrecision(15)) : available;
            if (qty > 0) { filledNow = true; fillEntry(db, position, qty, step.price, step.maker, time, recovered, options.maintenance); }
          }
        }
      }

      if (position.status === "OPEN") {
        if (!filledNow && item.bar.openTime >= position.opened_at! + position.max_hold_ms) close(db, position, bar.open, "TIME", item.bar.openTime, recovered);
        else {
          const exit = stepExit(position, bar, { limitFillBar: filledNow, mark: markBar, liquidation: position.liquidation });
          if (exit) close(db, position, exit.price, exit.reason, time, recovered);
          else position.mark = mark?.close ?? bar.close;
        }
      }
    }
    save(db, position);
    return position;
  });
}

/** Exit at a price observed now, by the operator or a strategy rule; also cancels a working order. */
export function closeNow(db: Db, id: number, price: number, now: number, reason: "OPERATOR" | "SIGNAL" = "OPERATOR"): Position {
  return transaction(db, () => {
    const position = one<Position>(db, "SELECT * FROM positions WHERE id = ?", id)!;
    if (!(price > 0)) throw new Error("Invalid exit price");
    endOrder(db, position, "CANCELLED", reason.toLowerCase(), now);
    if (Number(position.qty) > 0) close(db, position, price, reason, now, false);
    save(db, position);
    return position;
  });
}

export function cancelOrder(db: Db, id: number, reason: string, now: number): void {
  transaction(db, () => {
    const position = one<Position>(db, "SELECT * FROM positions WHERE id = ?", id)!;
    endOrder(db, position, "CANCELLED", reason, now);
    save(db, position);
  });
}
