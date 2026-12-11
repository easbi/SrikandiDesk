# SrikandiDesk

Ekstensi Chrome berbasis **Manifest V3 (Side Panel)** untuk membantu otomatisasi registrasi naskah keluar secara massal, sinkronisasi nomor naskah berdasarkan klasifikasi, pencatatan log pendaftaran, serta proses **Kirim Konsep** untuk naskah dengan status verifikator `BELUM` pada SRIKANDI.

## Fitur Utama

* **Pengisian Form Registrasi Naskah Keluar (`/pembuatan-naskah-keluar/registrasi-naskah-keluar`)**
  * Mengisi pilihan *dropdown* (`react-select`), *input* teks/textarea (`Nomor Naskah`, `Hal`, `Isi Ringkas`), tujuan eksternal, verifikator, penandatangan, serta melampirkan berkas surat (`.docx`/`.pdf`).
  * Menggunakan jeda langkah terukur (`2000 ms`) dan batas tunggu opsi agar komponen form yang lambat dimuat tidak terlewat.
  * Mendukung **auto-retry** saat mode bulk (`Running`) apabila pengisian gagal atau memiliki catatan peringatan (*warning*) sebelum beralih ke item berikutnya.

* **Sinkronisasi Klasifikasi & Pola Nomor Naskah (`realtime`)**
  * Perubahan nilai **Klasifikasi** pada bagian *Preset Naskah Keluar & Batch* (misalnya dari `VS.200` ke `KS.300`) langsung memperbarui **Pola Nomor Naskah** (`B-XXX/13740/KODE/TAHUN`) secara *realtime* serta memperbarui item antrean yang masih berstatus *pending*.

* **Manajemen Folder, Antrean & Riwayat**
  * Memilih folder lokal berisi berkas `.docx`/`.pdf` melalui **File System Access API** dan mengekstrak nama instansi tujuan dari nama file (dengan penghapusan *prefix* yang dapat diatur).
  * Dilengkapi filter status, pengurutan (*sort*), pencarian, tombol aksi per item (*Pilih*, *Ulang*), serta kontrol antrean (*Ulang Belum/Cek*, *Ulang Semua*, dan *Bersihkan Antrean*) sambil tetap menjaga riwayat log eksekusi.
  * Menyimpan log pendaftaran dan mendukung ekspor ke format **CSV**.

* **Ekstraksi Metadata Opsional dengan Gemini API**
  * Menyediakan kolom input **API Key Gemini** (opsional) serta tombol **Ekstrak AI** (dan opsi otomatis saat *scan* folder) untuk membantu membaca isi surat serta mengusulkan `kode_klasifikasi`, `hal`, dan `isi_ringkas`. Jika API key tidak diisi, ekstensi tetap berjalan normal tanpa panggilan AI.

* **Kirim Konsep dari Log Naskah Keluar (`/pembuatan-naskah-keluar/log-naskah-keluar`)**
  * Menunggu tabel daftar log selesai dimuat sebelum memindai baris dengan **Status Verifikator** `BELUM`.
  * Membuka halaman detail naskah melalui tombol **Lihat**, menunggu tombol **Kirim Konsep** muncul setelah halaman detail selesai dimuat, lalu mengkliknya dan melanjutkan ke item terpilih berikutnya.

## Struktur Berkas

* `manifest.json` — Konfigurasi Manifest V3, izin, *Side Panel*, dan *content scripts* untuk halaman form serta log naskah keluar SRIKANDI.
* `background.js` — *Service worker* untuk membuka *Side Panel* saat ikon ekstensi diklik dan membantu navigasi tab.
* `sidepanel.html` — Antarmuka panel samping untuk pengaturan folder, API key opsional, preset naskah, antrean, Kirim Konsep, dan log.
* `sidepanel.js` — Manajemen *state* persisten (`chrome.storage.local`), pemrosesan antrean/bulk/retry, integrasi Gemini API opsional, dan orkestrasi Kirim Konsep.
* `content.js` — Skrip interaksi DOM di halaman SRIKANDI untuk pengisian form, tunggu *load* tabel/detail, klik **Lihat**, dan klik **Kirim Konsep**.

## Cara Pemasangan (Load Unpacked)

1. Simpan seluruh berkas (`manifest.json`, `background.js`, `sidepanel.html`, `sidepanel.js`, `content.js`) ke dalam satu folder proyek.
2. Buka `chrome://extensions` (atau `edge://extensions`) dan aktifkan **Developer mode**.
3. Klik **Load unpacked**, lalu pilih folder proyek tersebut.
4. Klik ikon ekstensi untuk membuka **Side Panel**, lalu klik **Reload** pada halaman ekstensi setiap kali ada pembaruan kode.

## Catatan Penggunaan

* Pastikan Anda sudah masuk (*login*) ke akun SRIKANDI di tab browser sebelum menjalankan pengisian form maupun Kirim Konsep.
* Periksa kembali hasil pengisian form atau hasil ekstraksi AI sebelum atau sesudah *submit* agar sesuai dengan tata naskah dan klasifikasi arsip yang berlaku.