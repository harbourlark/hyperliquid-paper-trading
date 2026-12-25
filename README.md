# hyperliquid-paper-trading

A zero-API-key TypeScript paper trading engine and testnet execution CLI for Hyperliquid perpetuals, built with [`@siebly/hyperliquid-api`](https://www.npmjs.com/package/@siebly/hyperliquid-api), the leading community maintained open-source SDK for Hyperliquid.

![hyperliquid-paper-trading live terminal demo](https://raw.githubusercontent.com/harbourlark/hyperliquid-paper-trading/main/assets/demo.gif)

Paper trade Hyperliquid perpetuals against live mainnet or testnet L2 order book depth with VWAP slippage, taker fees, stop-loss and take-profit triggers, and real-time WebSocket PnL streaming. When a strategy is ready for live execution, pass `--testnet --live` (or `--live`) to route the exact same order commands through `@siebly/hyperliquid-api`.

## What it does

- **Live L2 order book fills**: market orders walk the live Hyperliquid order book to calculate depth-weighted VWAP, slippage in basis points, and fees.
- **Queue-aware resting limit orders**: non-marketable limit orders rest in the local ledger with their place in the queue. See [How resting limit orders fill](#how-resting-limit-orders-fill).
- **Stop-loss and take-profit triggers**: attach `--sl` and `--tp` levels to any order and let `hl-paper watch` close the position automatically on live WebSocket ticks.
- **Real-time WebSocket PnL stream**: subscribes to Hyperliquid `l2Book` channels for sub-second mark-to-market equity and unrealised PnL updates, with pure NDJSON output via `--json`.
- **Mainnet and testnet support**: add `--testnet` to any command to read Hyperliquid testnet books, stream testnet feeds, or submit testnet orders with `--live`.
- **Safe by default**: every command runs in local paper mode unless `--live` is passed explicitly with a dedicated API Wallet key.

## Requirements

- Node.js 20 or newer

## Installation

```bash
git clone https://github.com/harbourlark/hyperliquid-paper-trading.git
cd hyperliquid-paper-trading
npm install
npm run build
npm link   # optional, exposes the "hl-paper" command globally
```

Run commands with `node dist/cli.js` or, after `npm link`, with `hl-paper`.

## Quick start (zero API key required)

Initialise a paper account with $25,000 USDC and 10x default leverage:

```bash
hl-paper init --balance 25000 --leverage 10
```

List the top Hyperliquid perpetual markets by 24h volume (add `--testnet` for Hyperliquid testnet):

```bash
hl-paper markets --top 10
hl-paper markets --top 10 --testnet
```

Place a paper market buy against the live mainnet L2 order book with stop-loss and take-profit triggers:

```bash
hl-paper order BTC buy 0.25 --sl 45000 --tp 52000
```

Place a resting paper limit order:

```bash
hl-paper order ETH buy 2 --type limit --price 1200
```

Check mark-to-market equity, unrealised PnL, open positions, and resting orders:

```bash
hl-paper status
```

Stream live WebSocket L2 mids and trades, and auto-evaluate resting limit orders, stop-losses, and take-profits:

```bash
hl-paper watch --coins BTC,ETH --duration 15
hl-paper watch --coins BTC,ETH --duration 10 --json
```

Close a position (full or partial) and review the fill ledger:

```bash
hl-paper close BTC
hl-paper history
```

## How resting limit orders fill

A paper limit order that joins a price level sits behind the size already resting there, so a simple price touch is not enough to fill it.

1. At placement, `hl-paper order` reads the live L2 book and records the size resting at your limit price on your side as `queueAhead`. A level inside the spread or between levels starts at `0`.
2. `hl-paper watch` subscribes to the Hyperliquid `trades` WebSocket feed alongside `l2Book`. Each print at your limit price reduces `queueAhead` by the traded size.
3. The order fills at its limit price once volume at that level trades beyond the queue ahead of you, or as soon as a trade prints through the level (below a buy limit, above a sell limit).
4. While `queueAhead` is above `0`, a mid price that only touches the limit does not fill the order. The mid has to move through the level.

`hl-paper status` shows the remaining queue ahead for every resting order. Older state files load with a queue ahead of `0`, which keeps the previous touch-to-fill behaviour for those orders.

## Graduating to Hyperliquid testnet or mainnet (`--live`)

Copy `.env.example` to `.env` and configure a dedicated Hyperliquid API Wallet (Agent Wallet). Never place a main wallet private key in `.env`.

| Variable | Required for | Description |
| --- | --- | --- |
| `HYPERLIQUID_PRIVATE_KEY` | `--live` only | 32-byte hex private key for a dedicated Hyperliquid API Wallet |
| `HYPERLIQUID_ACCOUNT_ADDRESS` | Optional | Account address associated with the API Wallet |
| `HL_PAPER_STATE` | Optional | Custom path for the local paper ledger JSON file (defaults to `~/.hl-paper/account.json`) |

Submit a live order on Hyperliquid testnet:

```bash
hl-paper order BTC buy 0.01 --testnet --live
```

## Commands

| Command | Summary |
| --- | --- |
| `hl-paper init` | Initialise or reset the local paper trading account (`--balance`, `--fee-bps`, `--leverage`, `--state`) |
| `hl-paper markets` | Perpetual market overview sorted by `volume`, `funding`, or `oi` |
| `hl-paper order` | Execute a paper market/limit order against live L2 depth, or submit via `--live` |
| `hl-paper close` | Close all or part of an open paper position (`--size`, `--live`, `--testnet`) |
| `hl-paper status` | Mark open positions to live Hyperliquid mids and print equity, margin, and ROE |
| `hl-paper watch` | Stream live WebSocket L2 mids and trades, track real-time PnL, drain limit order queues, and fire SL/TP triggers |
| `hl-paper history` | Inspect executed paper fills with slippage bps, fees, and realised PnL |

Every command supports `--json` for machine-readable output (`watch --json` emits pure NDJSON with one JSON object per line).

## Development

```bash
npm run typecheck
npm test
npm run build
```

## Documentation and SDK links

- [Hyperliquid TypeScript SDK documentation](https://docs.siebly.com/hyperliquid/)
- [`@siebly/hyperliquid-api` on npm](https://www.npmjs.com/package/@siebly/hyperliquid-api)
- [Hyperliquid JavaScript SDK overview on siebly.io](https://siebly.io/sdk/hyperliquid/javascript)
- [Siebly exchange SDKs on siebly.com](https://siebly.com)
- Video walkthrough: [Hyperliquid Testnet API in TypeScript: SDK Tutorial](https://youtu.be/V3wJzICsMwU)

## Licence

MIT. See [LICENSE](LICENSE).
