// Phoenix (on-chain CLOB) book summary — pure functions, unit-tested in
// tests/phoenix.test.ts. The market account itself is decoded by
// @ellipsis-labs/phoenix-sdk (MarketState.loadFromAddress / getUiLadder);
// this module only turns a ladder into honest top-of-book numbers.
//
// Program PhoeNiXZ8ByJGLkxNfZRnkUfjvmuYqLR89jjFHGqdXY. Canonical SOL/USDC
// market 4DoNfFBfF7UokCC2FQzriy7yHK6DY6NVdYpuekQ5pRgg (base SOL
// So11111111111111111111111111111111111111112, quote USDC
// EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v; highest sequence number of
// the 13 SOL/USDC markets on the program, verified by getProgramAccounts
// scan 8 Dec 2026).
//
// LIVE BOOK CHECK (8 Dec 2026, ~22:05 UTC): the book is effectively dead —
// best bid $52.49 x 0.001 SOL, best ask $133.82 x 29.99 SOL, spread 87.3%,
// mid $93.16 vs Pyth/spot ~$59.35. The other 12 SOL/USDC markets are empty
// or joke books ($0.01 bids / $9,999,996 asks). A market that reads is
// reported with its real spread and a STALE_BOOK status — never presented
// as a live price source when its mid is nowhere near the oracle.

export interface BookLevel {
  price: number;
  quantity: number;
}

export interface BookSummary {
  bestBid: number | null;
  bestBidSize: number | null;
  bestAsk: number | null;
  bestAskSize: number | null;
  mid: number | null;
  spreadPct: number | null;
  status: "LIVE" | "THIN" | "STALE_BOOK" | "EMPTY";
}

export function summarizeBook(
  bids: BookLevel[],
  asks: BookLevel[]
): BookSummary {
  const bestBid = bids.length > 0 ? bids[0].price : null;
  const bestAsk = asks.length > 0 ? asks[0].price : null;
  if (bestBid === null || bestAsk === null || bestBid <= 0 || bestAsk <= 0) {
    return {
      bestBid,
      bestBidSize: bids.length > 0 ? bids[0].quantity : null,
      bestAsk,
      bestAskSize: asks.length > 0 ? asks[0].quantity : null,
      mid: null,
      spreadPct: null,
      status: "EMPTY",
    };
  }
  const mid = (bestBid + bestAsk) / 2;
  const spreadPct = ((bestAsk - bestBid) / mid) * 100;
  // A healthy CLOB top-of-book is sub-1% wide. >10% means the resting
  // orders are stale dust, not a market.
  const status =
    spreadPct <= 1 ? "LIVE" : spreadPct <= 10 ? "THIN" : "STALE_BOOK";
  return {
    bestBid,
    bestBidSize: bids[0].quantity,
    bestAsk,
    bestAskSize: asks[0].quantity,
    mid,
    spreadPct,
    status,
  };
}
