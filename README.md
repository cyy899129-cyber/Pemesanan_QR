# Digital Canteen — Kantin Rusunawa

Aplikasi pemesanan kantin berbasis QR untuk pembeli tanpa akun dan beberapa akun penjual. Menu, meja, pembayaran, dan pesanan disimpan di Supabase; pembaruan pesanan penjual menggunakan Supabase Realtime.

## Menyiapkan Supabase

1. Buat proyek Supabase.
2. Buka **SQL Editor**, lalu jalankan seluruh isi `supabase/schema.sql`. Skema ini membuat tabel `sellers`, `categories`, `products`, `tables`, `orders`, `order_items`, dan `payments`, kebijakan RLS, fungsi transaksi, serta publikasi Realtime.
3. Buka **Project Settings → API**. Salin Project URL dan **anon/public key** (bukan service role key) ke `js/config.js`.
4. Di pengaturan **Authentication → URL Configuration**, tambahkan URL aplikasi ke daftar Site URL/Redirect URLs. Untuk pengujian lokal, gunakan `http://localhost:8000/**`.
5. Jalankan situs melalui server HTTP, bukan dengan membuka file HTML langsung. Contoh dari folder proyek:

   ```powershell
   python -m http.server 8000
   ```

   Buka `http://localhost:8000`.
6. Daftarkan akun di **Masuk penjual → Daftar penjual**. Pendaftaran membuat akun penjual (tidak ada akun administrator) dan mengisi katalog awal yang dapat diedit atau dihapus.
7. Dari ruang penjual, buat QR meja di **Pengaturan & QR**. Cetak atau unduh QR; pembeli memindainya untuk mengisi nomor meja otomatis.

Kredensial Supabase di `js/config.js` harus berupa URL proyek dan anon/public key yang memang dirancang untuk aplikasi browser. Jangan pernah menaruh service role key di aplikasi frontend.

## Fitur

- **Penjual:** registrasi/login Supabase, dashboard statistik, CRUD menu, ketersediaan dan status aktif, varian berharga berbeda, pesanan realtime, transisi status, riwayat dengan filter tanggal, pengaturan profil/password, dan QR meja.
- **Pembeli:** katalog lintas penjual, pencarian, filter makanan/minuman dan penjual, urutan harga, pilihan varian, keranjang dengan catatan per menu, checkout tunai/QRIS, serta tautan status pesanan privat tanpa login.
- **Keamanan:** Row Level Security membatasi menu, pesanan, item pesanan, dan pembayaran penjual berdasarkan akun. Checkout pembeli menggunakan RPC yang memvalidasi meja, menu, ketersediaan, varian, jumlah, dan harga di database. Status publik memerlukan token rahasia per pesanan.
- **Responsif:** layout mobile-first untuk smartphone, tablet, dan desktop; navigasi penjual berubah menjadi navigasi bawah pada layar kecil.

QRIS pada tahap ini hanya pilihan metode pembayaran manual, bukan integrasi pemrosesan pembayaran.
