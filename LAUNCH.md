# Launch kit $COSIGN

Urutan kerja: GitHub, Netlify, X, lalu Pons. Token diluncurkan paling akhir, setelah produknya bisa dicoba orang.

## 1. GitHub

1. Buat repo publik, misalnya `cosign`.
2. Push seluruh folder ini (root berisi `mcp/`, `web/`, `netlify.toml`).
3. Deskripsi repo: `MCP server for Robinhood Chain. Your agent drafts the transaction, you sign it in your own wallet.`
4. Topics: `mcp`, `robinhood-chain`, `ai-agents`, `wallet`, `arbitrum-orbit`.
5. Isi `site.github` di `web/src/data/site.ts` dengan URL repo, lalu ganti `<your-repo-url>` di `web/src/pages/docs.astro` dan `mcp/README.md`.

## 2. Netlify

1. Netlify, Add new site, Import from Git, pilih repo.
2. Base directory, build command dan publish directory sudah diatur oleh `netlify.toml`, jadi biarkan kosong.
3. Ganti nama site menjadi `cosign-rh` agar domainnya `cosign-rh.netlify.app`. Kalau nama itu sudah dipakai orang, ganti domain di tiga tempat yang disebut di `README.md`.
4. Buka `/sign`, klik "Load a testnet example", lalu pastikan draft terbuka dan pengecekan jalan.

## 3. X

**Nama:** Cosign
**Handle:** pilih yang tersedia, misalnya `@cosign_rh`
**Bio:** `Your agent drafts. You sign. MCP server for Robinhood Chain. No keys held. $COSIGN`
**Link:** `https://cosign-rh.netlify.app`
**Avatar:** tanda tangan biru di atas garis (dari `web/public/favicon.svg`, render ke 400×400).
**Header:** `web/public/og.png` bisa dipakai sementara.

Setelah handle jadi, isi `site.x` di `web/src/data/site.ts`.

### Thread pertama (sebelum token)

1.
> AI agents can already move money. The question is who holds the pen.
>
> Cosign is an MCP server for Robinhood Chain. Your agent drafts the transaction. You read it in plain words and sign it in your own wallet.

2.
> The agent never sees a private key. There is no field for one.
>
> It writes a draft link instead. Open it, and the sign page tells you what the draft does, who receives it, and whether it simulates cleanly on chain.

3.
> Unlimited token approvals get flagged in red. Expired drafts can't be signed. You can cap how much ETH a draft may carry, and limit who it may go to.

4.
> Try it on testnet: [link]/sign
> "Load a testnet example" opens a draft that sends 0.0001 testnet ETH to a burn address.
>
> Code: [github link]

### Tweet peluncuran token

> $COSIGN is live on Pons.
>
> Contract: [address]
>
> The tool stays free. You don't need the token to use Cosign. The token is for the people who think agents should draft and humans should sign.

### Bahan konten berikutnya

- Rekaman layar 20 detik: agent di Claude membuat draft, link dibuka, tanda tangan di wallet, stempel "Countersigned" muncul.
- Satu tweet per tool, dengan screenshot draft yang dihasilkan.
- Draft approval tak terbatas yang ditandai merah, sebagai contoh kenapa membaca sebelum tanda tangan itu penting.
- Jangan klaim angka pengguna, partner, atau audit yang belum ada.

## 4. Pons

Cek ulang setiap opsi di form Pons saat itu, karena tampilan dan angkanya bisa berubah.

- **Nama / ticker:** Cosign / COSIGN
- **Gambar:** sama dengan avatar X.
- **Website:** `https://cosign-rh.netlify.app`
- **X dan GitHub:** isi keduanya. Repo yang bisa dicek adalah bukti terkuat proyek ini.
- **Creator tax:** rendah, 1 sampai 2%. Pons mengizinkan sampai 10%, tapi pajak tinggi di koin utilitas kecil terlihat seperti mau ambil untung cepat.
- **Whitelist:** jangan masukkan wallet sendiri ke whitelist. Kalau tetap beli di awal, umumkan jumlahnya di X.
- **Buyback & vest / holder fee sharing:** aktifkan hanya kalau kamu sanggup menjelaskannya dalam satu kalimat di X.
- **Pairing:** pair standar dulu. Pair dengan stock token boleh, tapi hanya kalau ada alasan yang bisa dijelaskan.

Setelah token live:

1. Isi `token.contract` di `web/src/data/site.ts`. Tentukan juga `token.holderMin`, yaitu jumlah $COSIGN minimum untuk membuka Desk. Kalau dibiarkan `null`, Desk tetap terbuka untuk semua orang. Lalu build dan deploy.
   Isi juga `token.ponsUrl`, `token.creatorFee`, `token.pair`, `token.creatorBuy` dan `token.buyback` sesuai form Pons. Yang masih `null` tampil sebagai garis kosong di halaman /token.
   Setelah swap kecil pertama yang kamu tanda tangani sendiri, tambahkan hash-nya ke `transactions` di `web/src/data/receipts.ts` supaya muncul di halaman /receipts.
2. Pasang tweet peluncuran dan pin.

## Yang harus dicek sebelum mulai

- RPC dan explorer di `mcp/src/network.js` dan `web/src/data/site.ts` sudah sesuai docs resmi Robinhood Chain.
- **RPC resmi diblokir di Indonesia.** DNS ISP mengarahkan `rpc.mainnet.chain.robinhood.com` ke halaman blokir (`aduankonten.id`). Website dan MCP sekarang otomatis pindah ke RPC publik dRPC (`robinhood.drpc.org`) kalau RPC resmi tidak menjawab. dRPC versi gratis membatasi jumlah request. Kalau pengguna ramai, pakai RPC berbayar lewat `COSIGN_RPC_URL`. Wallet pengguna yang memakai RPC resmi tetap bisa gagal di Indonesia. Itu urusan pengaturan wallet masing-masing.
- **Swap dan Pons buy sudah diuji ke chain sungguhan lewat simulasi** (`npm run check:chain` di folder `mcp`), tanpa mengirim apa pun. Swap 0,001 ETH ke PONS lewat router Uniswap hasilnya sama persis dengan quote. Buy 0,0005 ETH di curve Pons juga sama persis dengan hitungan Cosign. Yang belum pernah terjadi adalah transaksi sungguhan yang ditandatangani wallet. Lakukan satu swap kecil dan satu Pons buy kecil sendiri sebelum mengumumkannya.
- Nama "cosign" juga dipakai Sigstore (tool tanda tangan container). Ini tidak melanggar apa pun untuk memecoin, tapi pencarian "cosign" di Google dan GitHub akan banyak menampilkan Sigstore. Pakai "Cosign for Robinhood Chain" atau `$COSIGN` saat menyebut proyek ini.
- Paket npm `cosign-mcp` belum dipublikasikan. Selama belum, halaman install menyuruh orang menjalankan dari repo.
