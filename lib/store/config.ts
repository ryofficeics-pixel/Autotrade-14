import { configProblems, DEFAULT_CONFIG, type RiskConfig } from "../risk/config";
import { one, run, type Db } from "./db";

/** The active risk config. The first call stores the defaults as version 1; a stored version that is invalid throws. */
export function activeConfig(db: Db, now: number): { id: number; config: RiskConfig } {
  const row = one<{ id: number; json: string }>(db, "SELECT id, json FROM config_versions ORDER BY id DESC LIMIT 1");
  if (!row) return { id: saveConfig(db, DEFAULT_CONFIG, now), config: DEFAULT_CONFIG };
  const config = JSON.parse(row.json) as RiskConfig;
  // Profiles added after this version was stored start with their defaults; the operator's own values stay.
  const added = Object.keys(DEFAULT_CONFIG.profiles).some((name) => !(name in config.profiles));
  if (added) config.profiles = { ...DEFAULT_CONFIG.profiles, ...config.profiles };
  const problems = configProblems(config);
  if (problems.length) throw new Error(`Stored config ${row.id} is invalid: ${problems.join("; ")}`);
  return { id: added ? saveConfig(db, config, now) : row.id, config };
}

export function saveConfig(db: Db, config: unknown, now: number): number {
  const problems = configProblems(config);
  if (problems.length) throw new Error(problems.join("; "));
  return Number(run(db, "INSERT INTO config_versions (json, activated_at) VALUES (?, ?)", JSON.stringify(config), now).lastInsertRowid);
}
