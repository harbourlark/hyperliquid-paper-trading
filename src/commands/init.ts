import type { InitOptions } from '../args.js';
import { createPaperAccount } from '../engine.js';
import { formatUsd } from '../format.js';
import { resolveStatePath, saveAccount } from '../state.js';

export async function runInit(opts: InitOptions): Promise<void> {
  const statePath = resolveStatePath(opts.state);
  const account = createPaperAccount({
    balanceUsd: opts.balance,
    feeBps: opts.feeBps,
    defaultLeverage: opts.leverage,
  });
  saveAccount(statePath, account);

  if (opts.json) {
    console.log(JSON.stringify({ statePath, account }, null, 2));
    return;
  }

  console.log(`Paper account initialised at ${statePath}`);
  console.log(
    `Starting balance: ${formatUsd(account.initialBalanceUsd)}   Taker fee: ${account.feeBps} bps   Default leverage: ${account.defaultLeverage}x`,
  );
}
