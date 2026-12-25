# PUBLISHING — Checklist publikasi QIMISYU untuk Mad

Urutan di bawah adalah urutan aman. Jangan loncat ke pengumuman sebelum
uji wallet sungguhan (langkah 8) lolos. Semua ini QMS **Testnet** —
tidak ada dana asli yang terlibat.

## 1. Push kode ke GitHub

- [ ] `git status` bersih dari file yang tidak seharusnya ikut:
      `.env.local`, `.env.deploy` dan file secret lain **tidak boleh**
      ter-commit (sudah di-`.gitignore`, tapi cek sekali lagi).
- [ ] `npx tsc --noEmit` lolos.
- [x] Push ke repo publik `Madrawi29/Qimisyu`, lalu pastikan Vercel
      men-deploy commit terbaru dan situs live normal (Drops, Marketplace,
      Swap quote jalan, Turnstile bisa dilewati).

## 2. Deploy registry (QimisyuRegistry)

Script sudah siap dan ownership langsung ke wallet Mad dari constructor
(deployer throwaway tidak pernah memegang ownership):

```bash
npx hardhat compile
node scripts/run-with-deploy-env.mjs npx tsx scripts/deploy-registry.ts
```

- [x] Deploy tx terkirim 2026-12-25: `0x0f53435bcaef336b94c46781fc022e12c1590b4848061e3f5c5eb85f2fb0ecee`
      (pre-flight owner Genesis = wallet Mad lolos; ownership registry
      langsung ke wallet Mad dari constructor). Alamat registry:
      `0xE7515114fCA1d4f3EDeB65eE07EaA06699563ECB`. Catatan: saat langkah ini dicentang, chain QMS sedang
      macet di block 213352 dan tx masih menunggu konfirmasi — verifikasi
      `owner()` on-chain begitu block bergerak lagi, sebelum pengumuman.
- [x] Alamat registry dipasang sebagai default di `lib/config.ts`
      (env `NEXT_PUBLIC_QIMISYU_REGISTRY` tetap bisa menimpa).

## 3. Set env registry di Vercel + redeploy

- [x] Tidak perlu env: alamat default sudah di `lib/config.ts`, Vercel
      men-deploy otomatis dari push. Buka Marketplace untuk memastikan
      direktori membaca registry (awalnya kosong selain Genesis setelah
      langkah 4).

## 4. Register + feature Genesis dari apps

Hanya owner Genesis (wallet Mad / coobee) yang bisa register — memang
begitu desainnya, tidak ada jalur istimewa:

- [ ] Connect wallet Mad di apps, buka halaman koleksi Genesis, jalankan
      **Register** (isi deskripsi + banner bila diminta), konfirmasi tx.
- [ ] Jalankan **Feature** untuk Genesis (`setFeatured`), konfirmasi tx.
- [ ] Cek Marketplace: Genesis tampil sebagai koleksi featured dari
      registry, bukan lagi fallback lokal. Coba juga dari browser/incognito
      lain untuk memastikan orang lain melihatnya.

## 5. Verifikasi source di QMSScan

- [ ] **Registry**: verifikasi dengan constructor arg = wallet Mad
      (siap di `scripts/verify-args-registry.ts`; isi alamat registry
      hasil deploy saat submit).
- [ ] **Profiles**: verifikasi tanpa constructor args
      (`scripts/verify-args-profiles.ts`); kontraknya sudah live, source
      belum terverifikasi.
- [ ] Buka tab Code kedua kontrak di QMSScan dan pastikan source tampil
      (bukan hanya bytecode). Genesis + Marketplace sudah terverifikasi
      sebelumnya.

## 6. Cek pasangan Turnstile

- [ ] Di Vercel ada **keduanya**: `NEXT_PUBLIC_TURNSTILE_SITE_KEY` dan
      `TURNSTILE_SECRET_KEY` dari widget yang sama. Site key tanpa secret
      = gate gagal tertutup (pengunjung tidak bisa masuk); secret tanpa
      site key = tidak ada gate.
- [ ] Hostname widget di dashboard Cloudflare mencakup domain yang live
      (`qimisyu.vercel.app`, plus domain sendiri bila langkah 7 diambil).
      Token dari hostname lain ditolak server.
- [ ] Uji dari incognito: gate muncul, lolos sekali, lalu masuk. Matikan
      jaringan sebentar / blokir script untuk memastikan tombol
      **Try again** muncul, bukan stuck.

## 7. Domain sendiri (opsional)

- [ ] Beli/pakai domain, arahkan ke Vercel, tunggu SSL aktif.
- [ ] Tambahkan hostname baru ke widget Turnstile (langkah 6) **sebelum**
      mengumumkannya.
- [ ] Set `NEXT_PUBLIC_SITE_URL=https://<domain>` di Vercel + redeploy
      (metadata, OpenGraph, robots, sitemap ikut pindah).
- [ ] Peringatan phishing MetaMask bisa muncul lagi di domain baru —
      lihat langkah 9.

## 7b. Aktifkan login Privy (email / Google / wallet)

Kode sudah terintegrasi dan App ID Mad sudah terpasang sebagai
default. Yang masih harus Mad aktifkan sendiri di dashboard Privy
sebelum login berfungsi di live:

- [x] App Privy dibuat Mad; App ID publik dipasang sebagai default di
      `lib/config.ts` (env `NEXT_PUBLIC_PRIVY_APP_ID` tetap bisa
      menimpa, tidak perlu set env di Vercel).
- [ ] **Configuration > Authentication**: nyalakan **Email**, **Google**,
      dan **Wallet**. Embedded wallets: aktifkan pembuatan wallet
      Ethereum untuk pengguna tanpa wallet (di kode sudah
      `createOnLogin: users-without-wallets`).
- [ ] **Configuration > App settings > Domains > Allowed Origins**:
      tambahkan `https://qimisyu.vercel.app` dan
      `http://localhost:3000` (port wajib untuk localhost). Domain
      sendiri ditambahkan nanti bila langkah 7 diambil. Preview
      `*.vercel.app` generik tidak bisa di-whitelist oleh Privy.
- [x] App ID publik sudah di kode sebagai default; **App Secret jangan
      pernah** masuk frontend/env `NEXT_PUBLIC_`/chat.
- [ ] Uji dari incognito + HP: tombol header jadi **Log in** → login
      email (kode OTP) → embedded wallet terbentuk di QMS Testnet →
      ambil test QMS dari faucet ke wallet itu → mint Genesis.
      Ulangi dengan Google dan dengan MetaMask/WalletConnect.
      Pastikan gerbang Turnstile tetap lolos dan tidak ada error CSP
      di console (frame/connect Privy sudah diizinkan di
      `next.config.ts`).

## 8. Uji wallet sungguhan (Coobee + satu wallet lain)

Jalankan persis seperti pengguna baru, catat tx yang gagal:

- [ ] Wallet lain: connect → switch/add QMS Testnet → ambil test QMS dari
      faucet eksternal → swap QMS → test USDC → swap balik sebagian.
- [ ] Coobee: **Launch** koleksi kecil dengan metadata IPFS asli →
      wallet lain mint dari koleksi itu → metadata/art tampil.
- [ ] Wallet lain list NFT-nya → Coobee buy → cek kepemilikan pindah.
- [ ] Coobee make offer ke NFT wallet lain → wallet lain accept offer.
      Ulangi sekali dengan cancel offer dan cancel listing.
- [ ] Profil: pasang nama + avatar, buka `/user/<nama>` dari incognito
      (tanpa alamat wallet tampil), cek lonceng notifikasi.
- [ ] HP: buka semua menu dari bottom navigation, tabel activity tidak
      scroll menyamping, modal item nyaman ditutup.
- [ ] Disconnect wallet dari header, lalu connect lagi.

## 9. Laporan false positive MetaMask

- [ ] Draf laporan sudah disiapkan di luar repo
      (`workspace/proactivity/qimisyu-metamask-false-positive/DRAFT.md`,
      termasuk preseden quoridge.xyz dan teks issue GitHub siap
      copy-paste). **Belum disubmit — keputusan Mad.**
- [ ] Bila Mad setuju: submit ke Blockaid + allowlist MetaMask
      (eth-phishing-detect), lalu pantau statusnya. Sambil menunggu,
      pengguna yang kena peringatan diarahkan memverifikasi alamat
      kontrak di QMSScan sebelum lanjut.

## 10. Pengumuman

- [ ] Tulis pengumuman singkat: apa itu QIMISYU, link live, menu utama
      (Drops, Launchpad, Launch, Marketplace, Swap, Profile), cara mulai
      (faucet test QMS → connect → mint/launch).
- [ ] Sertakan peringatan testnet apa adanya: token tidak bernilai,
      kontrak belum diaudit, jangan kirim dana asli, jangan bagikan
      seed phrase.
- [ ] Jangan klaim "anti-kuantum penuh" — positioning-nya
      **quantum-ready**.
- [ ] Pantau jam pertama: gate Turnstile, quote swap, mint Genesis,
      dan notifikasi offer/penjualan.
