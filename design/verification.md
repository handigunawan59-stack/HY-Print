# Verifikasi perubahan HY Print

Tanggal: 1 November 2026 (Asia/Jakarta). Lingkungan: Windows, Node 24,
Chromium melalui Playwright CLI, Worker Cloudflare lokal dengan KV dan D1 lokal.
Tidak ada deployment atau perubahan tarif produksi dalam pengujian ini.

## Pemeriksaan otomatis

- `npm test`: 65 tes lulus, 0 gagal.
- `npm run build`: berhasil, tanpa peringatan ukuran chunk setelah mesin PDF
  dipisahkan dari font standar. Aset font, CMap, decoder, profil warna dan
  lisensinya disertakan dalam hasil build.
- `git diff --check`: tidak ada kesalahan whitespace.
- Server Vite dan Worker lokal menyajikan font TTF, CMap, decoder WASM dan
  profil ICC dengan data biner yang benar, bukan fallback HTML.

Tes baru mencakup rincian tarif per ukuran dan warna, fallback tarif dasar,
harga/kuantitas snapshot, batas jumlah sisi, persetujuan Word, ukuran kustom,
pilihan rentang tertunda, pilihan warna manual, luapan Word, gambar Word gagal,
salinan PDF, rotasi/crop, pemakaian ulang render hitam putih, dan formulir PDF.

## Alur browser yang diperiksa

| Skenario                                               | Hasil                                                                                          |
| ------------------------------------------------------ | ---------------------------------------------------------------------------------------------- |
| PDF A4 empat halaman, termasuk satu kosong, dan PDF A3 | Tugas campuran diblokir dengan petunjuk memilih kelompok kertas                                |
| Pilih A4, halaman 1–2, masing-masing dua salinan       | Empat sisi: dua hitam putih dan dua warna; Rp 4.000 dengan tarif dasar 500/1.500               |
| Konfirmasi dan unduh PDF final                         | Empat halaman dengan dimensi A4, urutan 1,1,2,2                                                |
| Inspeksi PDF yang benar-benar diunduh                  | Halaman hitam putih 2481 × 3508 piksel, piksel R=G=B; halaman warna masih memiliki teks sumber |
| DOCX sederhana                                         | Berhasil dikonversi, tetapi tugas diblokir sampai operator mencentang pemeriksaan Word         |
| PDF A4 dan Word, build terakhir                        | Empat sisi / Rp 3.000; hasil unduhan empat halaman dengan dimensi A4                           |
| Tarif khusus A4 700/2.000, tiga sisi BW dan dua warna  | Rp 6.100; ringkasan PDF terdahulu tetap Rp 4.000                                               |
| Warna Word diubah manual, ambang menjadi 100%          | Pilihan manual bertahan; empat sisi BW × 700 + satu warna × 2.000 = Rp 4.800                   |
| Desktop 1440 dan ponsel 390/320                        | Kontrol tersusun sesuai lebar; tidak ada luapan horizontal pada lebar layout                   |

Pengujian tarif khusus dilakukan hanya pada KV lokal dan dikembalikan ke tarif
dasar. Pemeriksaan browser menunggu respons penyimpanan sebelum memeriksa
subtotal. Respons 401 pemeriksaan sesi sebelum login adalah perilaku normal.

Artefak lokal yang diabaikan Git: `output/playwright/desktop-final.png`,
`mobile-final.png`, `final-a4.pdf`, `final-with-word.pdf`, dan render PNG.
Fixture sintetis tidak mengandung dokumen pelanggan.

## Batas verifikasi

Belum diuji pada printer fisik atau driver toko. Belum ada uji beban penuh
300 halaman sumber/250 sisi cetak, semua font Word, semua variasi DOCX,
PDF XFA, atau semua format gambar PDF khusus. Konversi Word tetap memerlukan
pemeriksaan operator; PDF dari Word menjadi jalur utama bila tata letak berbeda.
Kesiapan PDF dan perhitungan biaya tidak membuktikan keberhasilan cetak fisik.
