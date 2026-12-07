# BUILD-LOG — SolPerp Radar (Solana Perps hackathon)

## P1 — Wallet risk check, read-only (8 Des 2026 ~05:0x–06:0x WIB, branch `p1-blink`, BELUM merge/deploy)

Satu aksi wallet read-only: tempel alamat Solana apa pun → skor risiko
posisi riil dari akun User Drift/Velocity on-chain. Tanpa wallet connect,
tanpa signing, tanpa transaksi, tanpa dana, tanpa biaya.

- **Pilihan (a) atas (b) — alasan.** Blink ditolak dengan bukti: spec
  Actions mengharuskan POST mengembalikan transaksi base64 siap-sign
  (sRFC 32 "optional transaction" hanya proposal, bukan spec yang
  dirender klien); dan Phantom — salah satu juri — sudah menghentikan
  dukungan render Blink (dok. developer Phantom, via builderz.dev 2026).
  Blink tanpa tx tidak tervalidasi sebagai Action dan tidak tampil di
  dompet juri. Sebagai gantinya, cek wallet ini shareable via deep link
  `/?wallet=<address>` (pola yang sama dengan kalkulator).
- **Layout IDL — dua koreksi dari asumsi awal (dibayar probe).** Probe
  pertama (offset kira-kira dari memori: SpotPosition 48, posisi @488)
  menghasilkan angka sampah (quoteEntry 0, marketIndex 9/65535). Akar:
  layout dihitung dari IDL asli (@drift-labs/sdk 2.163.0 +
  @velocity-exchange/sdk 0.27.0, script `/tmp/idls/layout.cjs`):
  SpotPosition **40** byte (scaledBalance u64, bukan u128), posisi
  mulai @424; PerpPosition Drift **96** byte (marketIndex @+92),
  Velocity **80** byte (marketIndex @+76, tanpa field LP).
  Discriminator `account:User` = [159,117,95,227,239,151,58,236] cocok
  dengan IDL; re-derivasi PDA ["user", authority, sub] cocok untuk
  semua akun sampel. Entry = |quoteEntry|/|base| terverifikasi masuk
  akal vs mark oracle live.
- **Model risiko (jujur, berlabel).** Leverage riil tidak ada di chain,
  jadi yang dilaporkan: (1) survival leverage L* — leverage isolasi
  tertinggi yang bisa dibawa posisi tanpa likuidasi pada mark saat ini
  (long 1/(1−mark·(1−mm)/entry), short 1/(mark·(1+mm)/entry−1));
  posisi profit → L* tak hingga; (2) harga likuidasi closest-case pada
  leverage maksimum pasar; (3) skor 0–100 = 100−5·L* (≥20→0 OK,
  10→50 HIGH, 5→75 CRITICAL). Agunan cross-margin TIDAK dinilai
  (saldo spot butuh konversi cumulative-interest) — UI + API
  menyatakan ini eksplisit; posisi yang melewati harga closest-case
  BUKAN berarti terlikuidasi.
- **Bukti live (local production build, slot 478.752.244):**
  `GET /api/wallet-risk?address=DSy9HciexPeNLtWEBGSm4pmocpbC6cGeqA5rff7Hf6E3`
  → 3 posisi live Velocity: ETH-PERP short −1,283 @ $1.338,73 (mark
  $1.451,24, P&L −$144,35, L* 11,18×, 44 ELEVATED), HYPE-PERP short
  −12,9 @ $59,87 (mark $57,91, P&L +$25,29, profit, 0 OK), SOL-PERP
  long 40,5 @ $70,33 (mark $59,33, P&L −$450,72, L* 6,16×, 69 HIGH);
  ringkasan: notional $5.006,68, net P&L −$569,78, worst 69 HIGH.
  Alamat invalid → 400; alamat fresh (`1111…`) → 200, 0 posisi.
  `npm test` 18/18 (11 lama + 7 baru `tests/user.test.ts`); `npm run
  build` lolos, 6 route; `/` + `/?wallet=…` 200 di prod lokal.
- **File:** `lib/user.ts`, `tests/user.test.ts`,
  `app/api/wallet-risk/route.ts`, `app/page.tsx` (seksi "Check a
  wallet's perp risk" + tombol contoh live + `?wallet=`),
  `tsconfig.json` (`allowImportingTsExtensions` — perlu agar import
  `.ts` eksplisit lolos type-check Next SEKALIGUS `node --test`),
  `README.md` + log ini.
- **Tidak dikerjakan / penahan jujur:** (1) verifikasi di deploy live
  Vercel — butuh merge + redeploy koordinator (branch saja yang
  di-push); (2) penilaian agunan cross-margin penuh (butuh decode
  SpotMarket cumulative-interest — follow-up, bukan P1); (3) Blink
  tetap tidak ada — lihat alasan di atas; (4) satu `npm run build`
  sempat gagal saat file pekerja paralel (Jupiter/Phoenix/Pyth) sedang
  ditulis di checkout yang sama — build ulang sesudahnya lolos; file
  mereka TIDAK ikut commit ini.
- **Tidak disentuh:** form submit; `main` (push branch saja).

## H-2 (POLES 8 Des 2026 ~04:0x WIB, audit tetap 99,5/100)

Poles H-2 atas perintah maksimal otomatis (pelajaran Deck 92/100): bedah
ulang live + saingan, dua celah kecil yang masih bisa ditutup — keduanya
terverifikasi di build lokal identik + deployment live sesudah redeploy.

- **Copy basi /api/drift — DONE.** Route masih membawa note "On-chain
  Drift read deferred to polish" + komentar yang sama, padahal baca
  on-chain Drift SUDAH selesai di v2 (`/api/onchain` driftLegacy:
  program PAUSED, AMM beku slot 410.366.402, oracle terakhir $83,95).
  Note + komentar ditulis ulang jadi penunjuk yang benar ke driftLegacy.
  Bukti live: `curl /api/drift` menampilkan note baru.
- **Favicon 404 — DONE.** `/favicon.ico` 404 di live maupun lokal
  (repo tidak punya `public/` sama sekali) → 2–3 console error 404 di
  tiap muat halaman. Ditambah `public/favicon.ico` (32×32, PNG di dalam
  ICO, dibuat `scripts/make-favicon.mjs`, Node builtins saja: radar
  hijau di navy) + `icons` di metadata layout. Bukti live:
  `curl /favicon.ico` → 200.
- **Diverifikasi ulang, tidak berubah (bukan gap):** 5 route API 200
  data segar (SOL $59,51–59,56; slot ±478,73 jt; Liquid State live
  `stale: false`, liq24h $3,0 jt); `npm test` 11/11; kalkulator
  shareable memulihkan state dari URL (`?side=short&entry=60&lev=10&
  size=5000` → Short aktif, liq $65,67, jarak +10,39%, P&L ±$250 —
  rumus dicek tangan); mobile 390px tanpa overflow (alert strip +
  panduan 60 dtk terbaca); panel Drift legacy terlabel "paused since
  Apr 2026" + slot + oracle terakhir; video v2 oEmbed hidup
  (iavubHFW7Dc, "mas aldie"); halaman resmi tidak berubah (deadline
  tetap 8 Des 16:00 ET, $50.000/6 kursi, juri World/Phoenix/Solflare/
  Phantom).
- **Saingan beku:** ExitPlan terakhir push 2 Des; Market Guard 2 Des;
  PythMarkets 5 Des — dan commit terakhirnya justru Long Tail
  (CoinGecko → Predict, hackathon Superteam), fokus terbagi.
- **Tidak ditutup (alasan):** halaman CSR ("Loading…" di fetch tanpa
  JS) — refactor SSR streaming terlalu berisiko di H-2, UX berjS
  penuh dan terverifikasi; Pyth 401 eksternal (fallback CoinGecko +
  cross-check oracle on-chain jalan); integrasi pm-AMM (track lain,
  mencairkan entri — BUKAN gap).

## v3 (POLES P0/P1/P2) — LIVE 6 Des 2026 ~19:5x WIB, audit 99,5/100

Competitor-dissection polish, 9 small commits (`8f1c71f`…`623c17c`), each
verified on the live deployment (all 5 API routes 200 on repeated fresh
loads): Liquid State last-good fallback with explicit stale timestamps
(liquidations panel + alert leg can no longer die with the feed);
heatmap degrades to last good OI/spot with age labels; funding claim
straightened to exactly "OKX + Liquid State cross-check"; README gains a
"Verify it yourself" block (program + account addresses, Drift frozen
slot 410,366,402 / $83.95, 0.07% oracle cross-check) and a
claims→evidence→status table; Velocity decode + liquidation math
extracted to `lib/` with **11/11 unit tests** (`npm test`); implied
funding APR estimate from the on-chain premium (labelled estimate);
shareable calculator (state in URL + copy risk summary); mobile pass at
390px (no page overflow, denser tables).

## v2 (POLES) — LIVE 6 Des 2026 ~16:40 WIB, audit 98/100 → SIAP SUBMIT

Commit `d036e11` (main), deployment Vercel `dpl_9BkfDJEBSmbqKifB3wpFw2KNJnaY`
READY (production). Semua 5 route 200 di URL live.

**Gap Drift DITUTUP — dengan temuan yang lebih besar dari gap-nya:**
- IDL ter-deploy Drift diambil dari akun IDL Anchor on-chain: **v2.150.0**
  (SDK publik membawa v2.163 → layout 1240 byte vs akun 1216 byte; layout
  dari IDL ter-deploy totalnya persis 1216 byte, name @1000 cocok).
- Decode akun Drift SOL-PERP membuktikan: **Drift Protocol v2 PAUSED** —
  AMM terakhir update di slot 410.366.402 (±Apr 2026), oracle terakhir
  tercatat $83,95, status beku. Data Drift = data mati; menampilkannya
  sebagai "live" akan jadi klaim palsu (kriteria gugur).
- Penerus live-nya **Velocity** (program `vELoC1audYbSYVRXn1vPaV8Axoa9oU6BYmNGZZBDZ1P`,
  fork Drift — bedah GitHub: velocity-exchange/velocity-v1 DRIFT-TO-VELOCITY.md
  + IDL SDK v2.169.0 dari npm @velocity-exchange/sdk). Layout PerpMarket
  dari IDL itu totalnya persis **1560 byte** = ukuran akun live; name @424.
- Route baru `/api/onchain`: decode raw bytes PerpMarket Velocity
  (SOL/BTC/ETH/HYPE/ZEC-PERP) langsung dari RPC publik — oracle, mark/bid/
  ask TWAP, premium funding (mark vs oracle TWAP), OI long/short (base+USD),
  users, margin ratio init/maint + max leverage on-chain, umur data per slot.
  Sanity check runtime per market (panjang akun, nama, index) — gagal = error,
  bukan angka tebakan. Verifikasi live dari runtime Vercel: SOL oracle
  $58,893 vs CoinGecko $58,93 (selisih 0,07%); umur state AMM ±8–25 slot.
- Panel Drift legacy tampil sebagai sinyal kesehatan venue berlabel BEKU.
- Pyth Hermes tetap 401 (dua endpoint) → fallback CoinGecko mulus + label
  jujur + cross-check oracle on-chain di kartu harga.
- Strip alert risiko berambang eksplisit (premium ±0,10%; likuidasi 24j
  $1jt/$5jt; klaster likuidasi model ≥$250rb dalam ±3%; state AMM >5 menit)
  + kartu panduan "60 detik" untuk juri.
- Video demo v2 direkam ulang (tour2.mjs + narasi Piper lokal):
  `video/solperp-radar-demo-v2.mp4` (104 dtk, 8,6 MB) — frame panel
  on-chain terverifikasi visual. Upload YouTube = langkah browser agen
  induk; link submit memakai video v2 sesudah upload (fallback v1
  https://youtu.be/OpQ9-Y_pCyY).

**Skor audit v2 (rubrik ~/workspace/solana-perps/AUDIT-RUBRIK.md):**
A on-chain 25/25 · B kelengkapan 20/20 · C nilai produk 19,5/20 ·
D keandalan 15/15 · E kejujuran 10/10 · F paket 9/10 (video v2 siap,
swap link YouTube menunggu upload) → **98/100 ≥ 95 → SUBMIT.**

## v1 — LIVE 6 Des 2026 ~15:20 WIB

- **Repo (publik):** https://github.com/aldyferdiansyah3-lang/solperp-radar
  commit `72cc31e` (branch `main`)
- **Demo live:** https://solperp-radar.vercel.app
  (alias: https://solperp-radar-acme-1160.vercel.app)
  Vercel project `solperp-radar` (team ACME `acme-1160`), deployment
  `dpl_8XKbZTc9MnZWBHBSNnPQjL9oSaMS`, state READY, production.
- **Hackathon:** Perps and Prediction Markets, submissions close
  **Rabu 9 Des 2026 04:00 WIB** (Tue 8 Dec 4:00pm ET). Boy terdaftar
  sebagai ALDI FERDIANSYAH, participant #1,219, solo.

## Yang jalan (terverifikasi live, 6 Des 2026 ~15:18 WIB)

| Panel | Sumber | Angka live saat cek |
|---|---|---|
| SOL price | CoinGecko (+ OKX fallback) | $59.03, +2.38% 24h, vol $6.56B, mcap $35.0B |
| Chain health | Solana public mainnet RPC | slot 478.111.487, TPS 1.220, epoch 1106 (73,96%) |
| Perp markets | OKX public REST | SOL $59.54 / OI $150,4 jt; BTC $43.868 / OI $1,44 M; ETH $1.408 / OI $951,8 jt; funding SOL −6,45% APR |
| Funding by venue | OKX + Liquid State | OKX SOL funding −0,0059%/8h; LS regime Neutral |
| 24h liquidations | Liquid State free API | total $2.964.500, long 55%, top asset BTC |
| Liquidation heatmap | Model (OI OKX + leverage mix eksplisit) | band 0,5% ±10% sekitar spot, long/short terpisah |
| Risk calculator | Rumus isolated-margin eksak (mm 0,5%) | long/short, leverage 1–50×, liq price, margin, distance, health gauge, P&L ±5% |

- Build lokal: `next build` sukses (Next 15.5.29 — di-upgrade dari 15.1.0
  karena CVE-2025-66478), 4 API routes, First Load JS 108 kB.
- Semua 4 endpoint diuji lokal (port 3100) DAN di URL live — semua 200
  dengan angka nyata, bukan mock.
- Auto-refresh 15 detik; feed gagal → tampil "last good data", tidak
  ada angka fabrikasi.
- Biaya: **$0**. Tanpa kunci API berbayar, tanpa kartu, tanpa wallet.

## Yang belum jalan (jujur)

1. **Panel on-chain Drift (ditunda ke poles 7 Des).** Akar masalah
   terverifikasi: `@drift-labs/sdk` 2.163.0-beta.13 membawa IDL yang
   LEBIH BARU dari program Drift yang ter-deploy di mainnet — akun
   PerpMarket on-chain 1216 byte, IDL menghitung 1240; nama market ada
   di offset 1000 bukan 1016; Anchor coder gagal (`Union.decode`,
   `Cannot read properties of null`) dan `subscribe()` crash dengan
   cara yang sama. Raw `getAccountInfo` via RPC publik BERHASIL
   (akun SOL-PERP `8UJgxaiQx5nTrdDgph5FiahMmzduuLTLf5WmsPegYA6W`,
   owner program Drift), tapi offset field terverifikasi belum cocok
   (nilai "harga" mentah ~$83,9 jt vs harga pasar $59,26 — layout
   ter-deploy beda dari IDL). Jalur poles: ambil IDL program
   ter-deploy lalu decode manual dari raw bytes (skrip offset sudah
   ada di catatan kerja), atau Drift API dari runtime Vercel.
2. **Pyth Hermes 401.** Endpoint harga Pyth (`/v2/updates/price/latest`
   dan v1 `latest_price_feeds`) mengembalikan HTTP 401 "unauthorized"
   — dari VM maupun dari runtime Vercel (iad1). Harga live diambil
   dari CoinGecko (primer) + OKX ticker (fallback); Pyth tetap
   dicoba best-effort tiap request dan sumber aktual selalu dilaporkan.
3. **Binance / Bybit / Jupiter / Hyperliquid / Drift API tidak
   terjangkau dari lingkungan build ini** (000 / 451 geo-block /
   403). Dashboard v1 sengaja hanya memakai sumber yang terverifikasi
   bisa dijangkau: Solana RPC, CoinGecko, OKX, Liquid State.
4. **Devnet SOL dompet agen = 0** (cek `getBalance` devnet alamat
   `EieAQghw25nZYMqMq5SzA3e2BMZthro1U9cA6ayyFjx9` → 0 lamport).
   Tidak menghambat apa pun: dashboard 100% read-only, tidak butuh
   SOL untuk baca data.

## Metodologi (yang diklaim di UI)

- Funding APR = rate 8h × 1.095 (3×/hari × 365), tanpa compounding.
- Liquidation long = entry·(1−1/L)/(1−mm); short =
  entry·(1+1/L)/(1+mm); mm = 0,5%. Heatmap: leverage mix 5× 20%,
  10× 30%, 20× 30%, 40× 15%, 100× 5%, disebar merata dari spot ke
  jarak likuidasi tiap bucket — DILABELI sebagai model di UI.
- OI OKX: field `oiUsd` dipakai (bukan `oiCcy` — `oiCcy` ternyata
  jumlah kontrak/base, bukan USD; salah pakai = OI tampil 60× lebih
  kecil; ketahuan saat cross-check dengan Liquid State).

## Video demo — SELESAI direkam 6 Des ~15:30 WIB

- File: `~/workspace/solana-perps/video/solperp-radar-demo.mp4`
  (94 detik, 6,1 MB, 1280×800, H.264 + narasi Inggris).
- Direkam dengan Playwright (tour scripted di build lokal — Chromium
  tidak bisa menembus egress proxy ke URL live, jadi rekaman memakai
  server lokal yang kodenya identik dengan deploy).
- Narasi: TTS Inggris (~94 detik), menjelaskan problem → harga live →
  pasar perp → heatmap → kalkulator → funding/likuidasi.
- Frame dicek visual: hero, heatmap, kalkulator (Short, $5.000, liq
  $64,60), funding — semua terisi angka live yang benar.
- Upload ke YouTube channel "mas aldie" (Unlisted) — **SELESAI 6 Des
  15:31 WIB, terverifikasi independen via oEmbed**: https://youtu.be/OpQ9-Y_pCyY
  (ID OpQ9-Y_pCyY, judul persis, durasi 1:35, thumbnail kustom tampil,
  copyright check bersih). Channel: Mas Aldy99 (UC_YvVzlnJAP9I5t1uOm3Y7w).
- Thumbnail: `poster.png` (frame hero dashboard).

## Keputusan submit (aturan baru Boy 6 Des 15:20 + 15:25 WIB)

- Gerbang kelolosan NAIK 90 → **95–100**. Aturan 15 menit: submit
  apa adanya (di bawah maksimal) HANYA bila sisa waktu ke deadline
  < 15 menit.
- v1 saat ini jujur dinilai **~85–90** (produk jalan penuh + data live
  nyata, tapi panel on-chain Drift belum ada) → **BELUM SUBMIT**.
- Jalur ke 95: poles 7 Des — panel on-chain Drift (decode manual dari
  IDL ter-deploy / raw bytes; akun mentah sudah terbukti bisa dibaca),
  rapikan copy, uji ulang. Freeze 8 Des ~21:00 WIB; submit final saat
  gerbang 95 tercapai, atau di tembok deadline (<15 menit) dengan versi
  terbaik + laporan jujur. Deadline: 9 Des 04:00 WIB.

## Catatan waktu

- Mulai build 6 Des 14:49 WIB (dimajukan Boy 14:48 WIB).
- v1 live 6 Des ~15:20 WIB. Deadline submit 9 Des 04:00 WIB.
