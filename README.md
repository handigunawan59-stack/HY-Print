# HY Print — Pemeriksaan dan estimasi PDF

Aplikasi browser untuk memeriksa PDF dan menghitung estimasi biaya per halaman.
Dokumen dibaca di perangkat pengguna dan tidak diunggah. Tombol Cetak membuka
dialog cetak browser untuk halaman terpilih.

## Alur pengguna
1. Tambahkan PDF: maksimal 20 file, 50 MB per file, 1.000 halaman total.
2. Periksa pratinjau warna asli, persentase warna, status kosong, ukuran dan orientasi.
3. Koreksi klasifikasi warna/status kosong bila perlu. Reset warna mengaktifkan
   deteksi otomatis kembali pada dokumen aktif, tanpa mengubah koreksi status kosong.
4. Pilih halaman untuk estimasi melalui kotak pilihan atau rentang per dokumen.
   Pilihan halaman juga menjadi dasar untuk Cetak. Semua halaman tetap
   masuk pemeriksaan. Pilihan ukuran/klasifikasi pada panel
   biaya hanya menyaring estimasi. Untuk memasukkan halaman kosong, pilih
   **Semua klasifikasi** dan aktifkan **Hitung halaman kosong**. Halaman tersebut
   mendapat subtotal tersendiri dengan tarif hitam putih pada ukuran kertasnya.
5. Lihat subtotal per dokumen, ukuran dan klasifikasi. Tarif khusus ukuran
   dipakai jika tersedia; jika tidak, gunakan tarif dasar. Setiap halaman dihitung
   sekali, tanpa jumlah salinan atau batas 250 sisi dari alur lama.
6. Unduh laporan HTML atau CSV. Kedua format mencakup semua halaman, hasil
   deteksi otomatis, klasifikasi akhir, koreksi warna dan status kosong, pilihan
   halaman, status masuk estimasi, serta tarif dan subtotal.
   File HTML dapat dibuka langsung di browser dan menggunakan tata letak mendatar
   saat dicetak agar kolom tarif, subtotal, dan koreksi tetap terbaca.
   CSV menggunakan UTF-8 BOM. Jika dua PDF memiliki nama yang sama, impor kedua
   diberi nomor, misalnya `nota.pdf (2)`. Nama itu juga digunakan pada laporan.
7. Pilih **Semua halaman**, **Hitam putih saja**, atau **Warna saja**, lalu klik
   **Cetak**. Filter berlaku untuk halaman terpilih pada dokumen aktif dan
   mengikuti klasifikasi terbaru. **Warna saja** mempertahankan warna PDF.
   **Hitam putih saja** mengubah lembar cetak menjadi skala abu-abu.
   **Semua halaman** mencetak halaman terpilih sesuai klasifikasi tersebut dan
   menyertakan halaman terpilih yang ditandai kosong sebagaimana aslinya.
   Setiap PDF baru dimulai dengan **Semua halaman**. Saat kembali ke PDF
   sebelumnya, pilihan filter cetaknya dipulihkan. Ringkasan di bawah tombol
   Cetak menampilkan jumlah dan nomor halaman dalam urutan cetak.
   Atur printer, salinan, dan cetak bolak-balik di dialog browser.

## Pemeriksaan dan batasan
Pemeriksaan dan pratinjau mengikuti tampilan cetak PDF. Misalnya, stempel yang
diatur hanya muncul saat dicetak ikut diperiksa dan ditampilkan di pratinjau.
Jika seluruh teks berasal dari lapisan yang dipastikan tersembunyi saat dicetak,
halaman dapat ditandai kosong setelah pemeriksaan piksel pada dua resolusi.
PDF.js membaca sumber dengan aset font/CMap/decoder lokal. Deteksi kosong memakai
piksel dan bukti teks serta pemeriksaan resolusi lebih tinggi untuk kandidat kosong.
Persentase warna merupakan estimasi piksel, bukan konsumsi tinta. Panel kualitas
menandai ukuran/orientasi campuran dan warna dekat ambang. Pratinjau besar memiliki
zoom, tombol sebelumnya/berikutnya dan lompat halaman. PDF berkata sandi ditolak.
Word dan gambar tidak didukung. Kualitas scan dan hasil deteksi tetap perlu diperiksa.

Daftar dokumen hanya berada di memori browser. Refresh atau menutup tab menghapus
pekerjaan; browser diberi permintaan peringatan sebelum keluar. Unduh laporan dahulu.
Jika API tarif tidak tersedia, pemeriksaan tetap bisa dilakukan dengan ambang sementara
0,2%. Estimasi biaya tersedia saat tarif berhasil dimuat. Ketika tarif tiba,
aplikasi mengklasifikasikan seluruh halaman otomatis dengan ambang toko,
termasuk halaman yang sedang dibaca. Koreksi manual tetap berlaku.

## Admin dan deployment
API admin lama dipertahankan: tarif dasar/khusus dan ambang di Workers KV, hash kata
sandi di D1, cookie sesi terlindungi, pembatas login dan validasi origin.
Tarif dan secret produksi tidak diubah oleh rombakan antarmuka.

Gunakan Node.js 22.13+ atau Node.js 24. Jalankan `npm ci` untuk memasang
dependensi dan `npm run dev` untuk membuka aplikasi lokal.
Jalankan `npm test` untuk pengujian modul. Untuk menguji alur pengguna pada
build produksi, pasang Chromium sekali dengan `npx playwright install chromium`,
lalu jalankan `npm run test:browser`. Pengujian memakai PDF dan tarif contoh lokal.
Perintah `npm run build` juga membuat arsip kode sumber yang ditautkan dari footer.
Deployment mengikuti [CLOUDFLARE.md](CLOUDFLARE.md). Dokumen pelanggan dan keluaran
laporan tidak boleh diletakkan di `public/` atau `dist/`.
Modul produksi/konversi lama yang tidak diimpor entrypoint tidak disertakan build.

Lisensi GNU AGPL-3.0-or-later, lihat [LICENSE](LICENSE).

Pratinjau menampilkan 2, 4, atau 6 halaman per bagian sesuai lebar layar. Seluruh halaman
tetap diperiksa dan dicakup laporan. Cache render halaman dilepas setelah analisis;
proses memberi kesempatan browser memperbarui tampilan secara berkala. Kecepatan
dan kapasitas praktis tetap bergantung pada ukuran/kerumitan PDF dan memori perangkat.
Untuk halaman yang sangat panjang, resolusi gambar disesuaikan dengan batas kanvas
browser. Dimensi kertas tetap mengikuti PDF. Jika pemeriksaan kedua pada resolusi
lebih tinggi tidak memungkinkan, halaman tetap masuk estimasi dan dapat ditandai
kosong secara manual.

## Menyalin nomor halaman
Panel Salin nomor halaman menyediakan daftar Semua, Warna, Hitam putih, dan Kosong
untuk dokumen aktif. Nomor diringkas sebagai rentang, misalnya `1, 3, 5-8`.
Daftar mengikuti koreksi klasifikasi/status kosong, mencakup seluruh dokumen
(hingga 1.000 halaman), dan tidak berubah karena filter pratinjau atau pilihan
estimasi. Halaman kosong tidak masuk daftar warna atau hitam putih. Tombol
nonaktif bila kategori kosong atau analisis berjalan. Jika izin clipboard ditolak,
kolom nomor dipilih agar pengguna bisa menyalinnya secara manual.

## Ukuran selain A4
Panel Bukan A4 menampilkan jumlah dan nomor semua halaman yang ukuran aslinya
bukan A4 pada dokumen aktif, dengan tombol Salin dan rincian per ukuran.
A4 tegak/mendatar serta toleransi dimensi standar tetap dianggap A4.
Halaman kosong dan halaman di luar pilihan estimasi tetap diperiksa.
Ukuran standar dikelompokkan tanpa membedakan orientasi; ukuran kustom
dibedakan menurut dimensi (0,1 mm). PDF sumber dan perhitungan tarif tidak diubah.

## Koreksi melalui pratinjau
Kartu halaman hanya menampilkan label Warna, Hitam putih, atau Kosong.
Buka halaman untuk menampilkan kontrol klasifikasi dan isi halaman di dialog
pratinjau. Koreksi langsung memperbarui label, jumlah halaman, daftar salin,
laporan, dan estimasi tanpa mengubah PDF asli. Navigasi dialog menampilkan
pengaturan halaman aktif; koreksi massal tetap tersedia di Pilihan estimasi & koreksi.
