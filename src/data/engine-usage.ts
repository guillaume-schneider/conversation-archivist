import { getSetting, updateSetting } from "./store";
import type { Engine, TokenUsage } from "../engines/engine";

/**
 * What the moteurs with a key used (docs/moteurs.md, step 5): tokens by engine and by month, on
 * this device. The month's total stops the questions once an engine's cap is reached. Not
 * synced: each browser counts what it sent.
 */

export interface MonthUsage extends TokenUsage {
  calls: number;
}

type Ledger = Record<string, Record<string, MonthUsage>>;

const KEY = "engineUsage";

/** « 2026-12 », in local time. */
export function monthOf(date = new Date()): string {
  return date.getFullYear() + "-" + String(date.getMonth() + 1).padStart(2, "0");
}

/** An engine's months, the latest first. */
export async function usageOf(engineId: string): Promise<[string, MonthUsage][]> {
  const months = (await getSetting<Ledger>(KEY))?.[engineId] ?? {};
  return Object.entries(months).sort(([a], [b]) => b.localeCompare(a));
}

export async function addUsage(engineId: string, usage: TokenUsage, at = new Date()): Promise<void> {
  const month = monthOf(at);
  await updateSetting<Ledger>(KEY, ledger => {
    const all = ledger ?? {};
    const was = all[engineId]?.[month] ?? { input: 0, output: 0, calls: 0 };
    return { ...all, [engineId]: { ...all[engineId], [month]: { input: was.input + usage.input, output: was.output + usage.output, calls: was.calls + 1 } } };
  });
}

/** The estimate, in the currency of the engine's prices. */
export function costOf(usage: TokenUsage, prices: Engine["prices"]): number | undefined {
  return prices ? (usage.input * prices.input + usage.output * prices.output) / 1e6 : undefined;
}

/** What a session asks before sending, and tells once answered. */
export interface UsageLedger {
  /** Throws, saying why, when the engine reached its cap this month. */
  check(engine: Engine): Promise<void>;
  add(engine: Engine, usage: TokenUsage): Promise<void>;
}

export const engineLedger: UsageLedger = {
  async check(engine) {
    if (!engine.monthlyTokens) return;
    const month = (await usageOf(engine.id)).find(([name]) => name === monthOf())?.[1];
    const used = month ? month.input + month.output : 0;
    if (used >= engine.monthlyTokens) {
      throw new Error("« " + engine.name + " » a atteint son plafond de " + engine.monthlyTokens.toLocaleString("fr-FR") +
        " tokens ce mois-ci sur cet appareil (" + used.toLocaleString("fr-FR") + " utilisés) : Paramètres → Moteurs pour le relever");
    }
  },
  async add(engine, usage) {
    if (engine.usesKey) await addUsage(engine.id, usage);
  }
};
