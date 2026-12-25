import { all, one, run, transaction, type Db } from "../store/db";

/**
 * Double-entry ledger in 1e-8 USDT. Assets are positive; `capital`, `fees`, `funding` and `pnl` balance them, so every
 * transaction sums to zero. Asset accounts are per wallet.
 */
export type Wallet = "spot" | "futures";
export type Account = `${Wallet}:${"cash" | "reserved" | "position"}` | "capital" | "fees" | "funding" | "pnl";

export function post(db: Db, profile: string, kind: string, time: number, entries: Partial<Record<Account, number>>, positionId: number | null = null): void {
  const rows = Object.entries(entries).filter(([, amount]) => amount !== 0);
  if (rows.some(([, amount]) => !Number.isSafeInteger(amount))) throw new Error(`Ledger ${kind}: amounts must be whole units`);
  if (rows.reduce((sum, [, amount]) => sum + amount!, 0) !== 0) throw new Error(`Ledger ${kind}: entries do not balance`);
  if (rows.length === 0) return;
  const tx = (one<{ tx: number | null }>(db, "SELECT MAX(tx) AS tx FROM ledger")!.tx ?? 0) + 1;
  transaction(db, () => {
    for (const [account, amount] of rows) {
      run(db, "INSERT INTO ledger (tx, profile, account, amount, kind, position_id, time) VALUES (?, ?, ?, ?, ?, ?, ?)", tx, profile, account, amount!, kind, positionId, time);
      run(db, "INSERT INTO balances VALUES (?, ?, ?) ON CONFLICT DO UPDATE SET amount = amount + excluded.amount", profile, account, amount!);
    }
  });
}

export function balances(db: Db, profile: string): Record<Account, number> {
  const out: Record<Account, number> = { "spot:cash": 0, "spot:reserved": 0, "spot:position": 0, "futures:cash": 0, "futures:reserved": 0, "futures:position": 0, capital: 0, fees: 0, funding: 0, pnl: 0 };
  for (const row of all<{ account: Account; amount: number }>(db, "SELECT account, amount FROM balances WHERE profile = ?", profile)) out[row.account] = row.amount;
  return out;
}

/** Violated accounting rules, empty when the books are consistent. A violation halts the profile. */
export function invariantProblems(db: Db, profile: string): string[] {
  const problems: string[] = [];
  const balance = balances(db, profile);
  for (const row of all<{ account: Account; amount: number }>(db, "SELECT account, SUM(amount) AS amount FROM ledger WHERE profile = ? GROUP BY account", profile)) if (row.amount !== balance[row.account]) problems.push(`${row.account} balance differs from the ledger`);
  if (Object.values(balance).reduce((sum, value) => sum + value, 0) !== 0) problems.push("ledger does not sum to zero");
  if (one(db, "SELECT tx FROM ledger WHERE profile = ? GROUP BY tx HAVING SUM(amount) <> 0 LIMIT 1", profile)) problems.push("a ledger transaction does not balance");
  for (const wallet of ["spot", "futures"] as const) {
    for (const part of ["cash", "reserved", "position"] as const) if (balance[`${wallet}:${part}`] < 0) problems.push(`${wallet} ${part} is negative`);
    const held = one<{ cost: number | null; reserved: number | null }>(db, "SELECT SUM(cost) AS cost, SUM(reserved) AS reserved FROM positions WHERE profile = ? AND market = ?", profile, wallet)!;
    if ((held.cost ?? 0) !== balance[`${wallet}:position`]) problems.push(`${wallet} position value differs from the ledger`);
    if ((held.reserved ?? 0) !== balance[`${wallet}:reserved`]) problems.push(`${wallet} reservations differ from the ledger`);
  }
  const totals = one<{ pnl: number | null; fees: number | null; funding: number | null }>(db, "SELECT SUM(pnl) AS pnl, SUM(fees) AS fees, SUM(funding) AS funding FROM positions WHERE profile = ?", profile)!;
  if ((totals.pnl ?? 0) !== -balance.pnl + 0 || (totals.fees ?? 0) !== balance.fees || (totals.funding ?? 0) !== -balance.funding + 0) problems.push("position results differ from the ledger");
  for (const row of all<{ id: number; qty: string; fills: string | null }>(db, `SELECT p.id, p.qty, (SELECT group_concat(CASE kind WHEN 'ENTRY' THEN f.qty ELSE '-' || f.qty END) FROM fills f WHERE f.position_id = p.id) AS fills FROM positions p WHERE profile = ? AND (status = 'OPEN' OR closed_at > (SELECT MAX(time) - 86400000 FROM ledger))`, profile)) {
    const net = (row.fills ?? "0").split(",").reduce((sum, value) => sum + Number(value), 0);
    if (Math.abs(net - Number(row.qty)) > 1e-9 * Math.max(1, Math.abs(net))) problems.push(`position ${row.id} quantity differs from its fills`);
  }
  return problems;
}
