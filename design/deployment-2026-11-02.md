# Deployment HY Print

Tanggal: 2 November 2026, Asia/Jakarta.

- Situs: https://hy-print.handigunawan59-aa6.workers.dev
- Versi diterbitkan: `8f0bdf6b-893d-424f-beb2-c89d7ad4befb`.
- Versi sebelumnya: `5453a848-face-45cd-951e-1b1533489e40`.
- `npm test`: 65 lulus, 0 gagal.
- `npm run build`: berhasil.
- Migrasi D1 remote: tidak ada migrasi tertunda.
- Secret produksi yang diperlukan sudah tersedia; tidak diubah.
- Deployment melalui `wrangler deploy` berhasil.
- Pemeriksaan browser online: halaman baru tampil, API pengaturan serta aset
  font, CMap, dan decoder WASM mengembalikan HTTP 200.
- Tarif produksi terbaca 500 hitam putih / 1.000 warna, ambang 0,2%; pengujian
  tidak mengubah tarif. PDF uji empat halaman dengan satu halaman kosong
  menghasilkan tiga sisi, total Rp 2.000, dan PDF final berhasil diunduh.
- PDF hasil unduhan diperiksa memiliki tiga halaman.

Pemeriksaan langsung dengan Python urllib mendapat HTTP 403; browser Chromium
dapat membuka situs dan menyelesaikan alur ekspor PDF. Pengujian printer fisik
tetap berada di luar cakupan deployment ini.
