import type { ErrorCode, FieldCode } from "@app/contract";

// Every sentence of the app in Indonesian, its first language. Write each language from the
// idea, never as a translation. The writing skill of this repository has the rules.
export const id = {
  app: {
    language: "Bahasa",
    languages: { id: "Indonesia", en: "English" },
    skipToContent: "Langsung ke isi",
  },
  start: {
    title: "Urusan rumah, dicatat bareng",
    intro: "{name} mencatat tagihan, kendaraan, dan barang di rumah, lalu mengingatkan sebelum jatuh tempo.",
    notYet: "Aplikasinya masih kami bangun. Belum ada yang bisa dicoba di sini.",
  },
  notFound: {
    title: "Halaman ini tidak ada",
    text: "Link-nya mungkin salah atau sudah tidak berlaku.",
    back: "Ke halaman awal",
  },
  failed: {
    title: "Halaman ini gagal dibuka",
    text: "Datamu aman. Coba muat ulang halamannya.",
    again: "Muat ulang",
  },
  mail: {
    code: {
      subject: "{code} adalah kode masuk {name}",
      text: "Kode masukmu: {code}\n\nMasukkan kode ini di halaman tempat kamu memintanya. Kode berlaku 10 menit.\n\nJangan berikan kode ini ke siapa pun, termasuk yang mengaku dari {name}. Kalau kamu tidak memintanya, abaikan email ini.",
    },
  },
  errors: {
    invalid: "Ada isian yang belum benar.",
    wrong_code: "Kodenya salah. Cek lagi email dari kami.",
    sign_in_needed: "Masuk dulu untuk melanjutkan.",
    fresh_code_needed: "Untuk langkah ini, masukkan kode baru dari email.",
    not_allowed: "Kamu tidak punya izin untuk ini.",
    wrong_origin: "Permintaan ini tidak datang dari halaman kami, jadi kami tolak.",
    not_found: "Ini tidak ada, atau kamu tidak punya akses.",
    stale: "Baru saja ada yang mengubah ini. Lihat dulu isinya yang terbaru, lalu ulangi.",
    changed_since: "Isinya sudah berubah sejak diminta. Permintaannya perlu dibuat lagi.",
    already_closed: "Ini sudah ditandai selesai sebelumnya.",
    bin_not_empty: "Masih ada isinya di tempat sampah. Kosongkan dulu, lalu ulangi.",
    last_owner: "Rumah ini butuh pemilik. Pilih penggantimu dulu.",
    home_is_closing: "Rumah ini sedang ditutup, jadi isinya hanya bisa dibaca.",
    full: "Sudah penuh. Hapus dulu yang sudah tidak dipakai, lalu kosongkan tempat sampah.",
    gone: "Ini sudah tidak berlaku.",
    too_large: "Ukurannya terlalu besar.",
    wrong_type: "Jenis file ini tidak bisa dipakai.",
    too_many: "Terlalu sering dalam waktu singkat. Tunggu sebentar, lalu coba lagi.",
    broken: "Ada yang rusak di pihak kami. Coba lagi sebentar lagi.",
    not_ready: "Kami belum siap menerima permintaan. Coba lagi sebentar lagi.",
  } satisfies Record<ErrorCode, string>,
  fields: {
    required: "Bagian ini perlu diisi.",
    unknown_field: "Ada isian yang tidak kami kenal.",
    wrong_format: "Format isian ini belum benar.",
    too_short: "Ini terlalu pendek.",
    too_long: "Ini terlalu panjang.",
    too_small: "Angkanya terlalu kecil.",
    too_big: "Angkanya terlalu besar.",
    not_an_option: "Pilih salah satu dari daftar.",
    date_in_past: "Tanggal ini sudah lewat.",
    date_in_future: "Tanggal ini belum tiba.",
    odometer_required: "Isi angka odometer, karena servis ini dihitung dari kilometer.",
  } satisfies Record<FieldCode, string>,
} as const;
