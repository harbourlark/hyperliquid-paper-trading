import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { createPaperAccount } from './engine.js';
import type { PaperAccount } from './types.js';

export function resolveStatePath(explicitPath?: string): string {
  if (explicitPath && explicitPath.trim().length > 0) {
    return resolve(explicitPath.trim());
  }
  const envPath = process.env.HL_PAPER_STATE?.trim();
  if (envPath) {
    return resolve(envPath);
  }
  return join(homedir(), '.hl-paper', 'account.json');
}

export function loadAccount(statePath: string): PaperAccount {
  if (!existsSync(statePath)) {
    const fresh = createPaperAccount({
      balanceUsd: 10_000,
      feeBps: 3.5,
      defaultLeverage: 10,
    });
    saveAccount(statePath, fresh);
    return fresh;
  }
  const raw = readFileSync(statePath, 'utf8');
  const parsed = JSON.parse(raw) as PaperAccount;
  if (!parsed || parsed.version !== 1 || typeof parsed.cashBalanceUsd !== 'number') {
    throw new Error(`Invalid paper account state file at ${statePath}. Run "hl-paper init" to reset.`);
  }
  // Older state files have no queue-ahead fields on resting orders.
  for (const order of parsed.openOrders ?? []) {
    if (typeof order.queueAhead !== 'number') order.queueAhead = 0;
    if (typeof order.initialQueueAhead !== 'number') order.initialQueueAhead = order.queueAhead;
  }
  return parsed;
}

export function saveAccount(statePath: string, account: PaperAccount): void {
  mkdirSync(dirname(statePath), { recursive: true });
  writeFileSync(statePath, JSON.stringify(account, null, 2) + '\n', 'utf8');
}
