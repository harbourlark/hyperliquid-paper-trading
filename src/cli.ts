#!/usr/bin/env node
import { HyperliquidApiError } from '@siebly/hyperliquid-api';
import { parseCliArgs, UsageError } from './args.js';
import { runClose } from './commands/close.js';
import { runHistory } from './commands/history.js';
import { runInit } from './commands/init.js';
import { runMarkets } from './commands/markets.js';
import { runOrder } from './commands/order.js';
import { runStatus } from './commands/status.js';
import { runWatch } from './commands/watch.js';
import { loadDotEnv } from './hyperliquid.js';

const VERSION = '1.0.0';

const HELP = `hl-paper: Hyperliquid paper trading engine and testnet CLI powered by @siebly/hyperliquid-api

Usage:
  hl-paper <command> [options]

Commands:
  init       Initialise or reset a local paper trading account
  markets    Live Hyperliquid perpetuals overview (mid, volume, OI, funding)
  order      Place a paper order against live L2 depth (or --live on mainnet/testnet)
  close      Close an open paper position (full or partial) against the live L2 book
  status     Mark-to-market equity, unrealised PnL, open positions and resting orders
  watch      Stream live WebSocket prices, PnL and auto-trigger resting limits, SL and TP
  history    Show paper trade fill ledger with slippage, fees and realised PnL

Run "hl-paper <command> --help" for command options.
`;

const COMMAND_HELP: Record<string, string> = {
  init: `Usage: hl-paper init [--balance USD] [--fee-bps BPS] [--leverage N] [--state FILE] [--json]

  --balance USD   Starting USDC balance (default 10000)
  --fee-bps BPS   Simulated taker fee in basis points (default 3.5)
  --leverage N    Default leverage for margin and ROE display (default 10)
  --state FILE    Path to the local paper account JSON file
  --json          Print JSON output
`,
  markets: `Usage: hl-paper markets [--top N] [--sort volume|funding|oi] [--json] [--testnet]

  --top N        Number of markets to display (default 15)
  --sort FIELD   Sort by volume (default), funding or oi
  --json         Print JSON instead of a table
  --testnet      Query Hyperliquid testnet
`,
  order: `Usage: hl-paper order <COIN> <buy|sell> <SIZE> [options]

  --type TYPE     market (default) or limit
  --price PX      Limit price (required for --type limit)
  --sl PX         Optional stop-loss trigger price (evaluated by hl-paper watch)
  --tp PX         Optional take-profit trigger price (evaluated by hl-paper watch)
  --tif TIF       Ioc (default for market), Gtc (default for limit) or Alo
  --reduce-only   Only reduce an existing opposing position
  --live          Submit a real order via @siebly/hyperliquid-api (requires HYPERLIQUID_PRIVATE_KEY)
  --testnet       Use Hyperliquid testnet
  --state FILE    Path to the local paper account JSON file
  --json          Print JSON output
`,
  close: `Usage: hl-paper close <COIN> [--size N] [--live] [--testnet] [--state FILE] [--json]

  --size N        Optional partial close size (defaults to full position)
  --live          Submit a real reduce-only order (requires HYPERLIQUID_PRIVATE_KEY)
  --testnet       Use Hyperliquid testnet
  --state FILE    Path to the local paper account JSON file
  --json          Print JSON output
`,
  status: `Usage: hl-paper status [--state FILE] [--json] [--testnet]

  --state FILE    Path to the local paper account JSON file
  --json          Print JSON output
  --testnet       Mark positions against Hyperliquid testnet mids
`,
  watch: `Usage: hl-paper watch [--coins BTC,ETH] [--duration SECONDS] [--state FILE] [--json] [--testnet]

  --coins LIST       Comma-separated extra coins to print alongside open positions
  --duration SECONDS Stop streaming after this many seconds
  --state FILE       Path to the local paper account JSON file
  --json             Emit pure NDJSON updates (one JSON object per line)
  --testnet          Stream Hyperliquid testnet WebSocket feeds
`,
  history: `Usage: hl-paper history [--limit N] [--coin COIN] [--state FILE] [--json]

  --limit N       Maximum number of recent fills to display (default 20)
  --coin COIN     Filter fills by coin symbol
  --state FILE    Path to the local paper account JSON file
  --json          Print JSON output
`,
};

async function main(): Promise<void> {
  loadDotEnv();
  const parsed = parseCliArgs(process.argv.slice(2));

  switch (parsed.command) {
    case 'help':
      console.log(parsed.topic && COMMAND_HELP[parsed.topic] ? COMMAND_HELP[parsed.topic] : HELP);
      return;
    case 'version':
      console.log(`hl-paper ${VERSION}`);
      return;
    case 'init':
      await runInit(parsed);
      return;
    case 'markets':
      await runMarkets(parsed);
      return;
    case 'order':
      await runOrder(parsed);
      return;
    case 'close':
      await runClose(parsed);
      return;
    case 'status':
      await runStatus(parsed);
      return;
    case 'watch':
      await runWatch(parsed);
      return;
    case 'history':
      await runHistory(parsed);
      return;
  }
}

main().catch((err: unknown) => {
  if (err instanceof UsageError) {
    console.error(`Usage error: ${err.message}`);
    process.exitCode = 2;
    return;
  }
  if (err instanceof HyperliquidApiError) {
    console.error(`Hyperliquid API error: ${err.message}`);
    process.exitCode = 1;
    return;
  }
  console.error(`Error: ${err instanceof Error ? err.message : String(err)}`);
  process.exitCode = 1;
});
