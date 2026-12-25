// What only the server says: emails, Telegram, and the copy that somebody downloads. Browsers never load it.
export const serverId = {
  // Di dalam berkas yang diunduh. Harus bisa dibaca bertahun-tahun lagi, tanpa aplikasi ini.
  copy: {
    made: "Salinan catatan per {day}. Buktinya ada di folder “{folder}”. Berkas data.json untuk dibaca program lain.",
    folder: "bukti",
    nothing: "Belum ada catatan di sini.",
    day: "Tanggal",
    what: "Catatan",
    amount: "Jumlah",
    more: "Keterangan",
    due: "Belum selesai: {days}",
    everyKm: "tiap {count, number} km",
    done: "Selesai",
    skipped: "Dilewati",
    paidBy: "Dibayar {name}",
    km: "{count, number} km",
    forWhom: "Untuk {name}",
    plate: "Plat nomor {plate}",
    brand: "Merek {brand}",
    room: "Ada di {room}",
    boughtOn: "Dibeli {day}",
    archived: "Sudah diarsipkan, tidak diingatkan lagi.",
    missing: "{name} (berkasnya sudah tidak ada)",
  },
  mail: {
    code: {
      subject: "{code} adalah kode masuk {name}",
      text: "Kode masukmu: {code}\n\nMasukkan kode ini di halaman tempat kamu memintanya. Kode berlaku 10 menit.\n\nJangan berikan kode ini ke siapa pun, termasuk yang mengaku dari {name}. Kalau kamu tidak memintanya, abaikan email ini.",
    },
    day: {
      subject: "{count, plural, other {# hal perlu kamu urus}}",
      line: "{thing}: {title}, {when}",
      lineAtHome: "{thing} di {home}: {title}, {when}",
      more: "{count, plural, other {dan # lagi}}",
      personal: "{count, plural, other {# hal di ruang pribadimu}}",
      when: {
        due: {
          late: "sudah lewat sejak {day}",
          today: "jatuh tempo hari ini",
          tomorrow: "jatuh tempo besok",
          later: "jatuh tempo {day}",
        },
        runsOut: {
          late: "mungkin sudah habis sejak {day}",
          today: "kira-kira habis hari ini",
          tomorrow: "kira-kira habis besok",
          later: "kira-kira habis {day}",
        },
        ends: {
          late: "sudah berakhir {day}",
          today: "berakhir hari ini",
          tomorrow: "berakhir besok",
          later: "berakhir {day}",
        },
        unknown: "tanggal berikutnya belum diisi",
      },
      open: "Sudah beres? Tandai di {name}: {url}",
      stop: "Tidak mau email seperti ini lagi? Matikan di sini: {url}",
    },
    test: {
      title: "Sudah bisa",
      text: "Pengingat dari {name} akan muncul seperti ini.",
    },
    telegram: {
      subject: "Telegram tersambung ke akunmu",
      text: "Telegram {person} baru saja disambungkan ke akun {name}-mu. Pengingat dan kabar rumah masuk ke sana juga, dan bisa ditandai beres dari sana.\n\nBukan kamu? Putuskan di sini: {url}",
    },
    program: {
      private: "“Hanya saya”",
      subject: "Ada program yang tersambung ke {home}",
      text: "{from, select, none {Program {name} untuk terminal} other {Aplikasi AI dari {from}}} baru saja disambungkan ke {home} pakai akunmu. {canWrite, select, true {Program ini bisa melihat catatan di sana, menambah, dan mengubahnya.} other {Program ini cuma bisa melihat catatan di sana.}}\n\nBukan kamu? Putuskan di sini: {url}",
    },
    news: {
      wants_to_join: {
        subject: "Ada yang mau ikut masuk ke rumahmu",
        text: "{person} mau ikut masuk ke {home}. Kalau kamu kenal orangnya, izinkan di aplikasi. Kalau tidak, tolak saja.",
      },
      welcome_home: {
        subject: "Kamu sudah boleh masuk",
        text: "Kamu sudah tergabung di {home}. Tagihan dan catatannya sekarang bisa kamu lihat juga.",
      },
      no_longer_in_home: {
        subject: "Kamu dikeluarkan dari sebuah rumah",
        text: "Kamu sudah dikeluarkan dari {home}. Salinan catatannya ada di pengaturan, dan bisa kamu unduh selama 30 hari.",
      },
      new_owner: {
        subject: "Rumahmu punya pemilik baru",
        text: "{person} sekarang juga pemilik {home}. Pemilik bisa mengatur siapa yang tinggal di sana.",
      },
      you_are_owner: {
        subject: "Kamu sekarang pemilik rumah",
        text: "Kamu sekarang juga pemilik {home}. Kamu bisa mengatur siapa yang tinggal di sana.",
      },
      home_is_closing: {
        subject: "Sebuah rumah akan ditutup",
        text: "{home} ditutup oleh pemiliknya. Kamu masih bisa membaca isinya dan mengunduh salinannya sampai {day}. Setelah itu semuanya dihapus.",
      },
      ownership_claimed: {
        subject: "Ada yang minta jadi pemilik rumah",
        text: "{person} minta jadi pemilik {home}, karena sudah 60 hari tidak ada pemilik yang membuka aplikasi. Kalau kamu pemiliknya, cukup buka aplikasinya sebelum {day}, dan permintaan ini berhenti.",
      },
      claim_ended: {
        subject: "Permintaanmu berhenti",
        text: "Pemilik {home} sudah aktif lagi, jadi permintaanmu untuk jadi pemilik berhenti.",
      },
      took_over: {
        subject: "Ada yang mengambil alih rumahmu",
        text: "{person} sekarang juga pemilik {home}, karena kamu lama tidak membuka aplikasi. Kalau kamu tidak setuju, ambil kembali rumahnya sebelum {day}.",
      },
      taken_back: {
        subject: "Kamu bukan pemilik lagi",
        text: "{person} mengambil kembali {home}. Kamu tetap tergabung sebagai anggota.",
      },
      somebody: "Seseorang",
      open: "Lihat di {name}: {url}",
      stop: "Tidak mau email seperti ini lagi? Matikan di sini, termasuk pengingat harian: {url}",
    },
  },
  telegram: {
    ask: "Sambungkan Telegram ini ke akun {name} milik {account}? Setelah itu pengingat dan kabar rumahnya masuk ke sini.",
    askNameless:
      "Sambungkan Telegram ini ke akun {name} yang baru saja membuat link ini? Setelah itu pengingat dan kabar rumahnya masuk ke sini.",
    yes: "Ya, sambungkan",
    no: "Bukan akunku",
    linked:
      "Sudah tersambung. Pengingat dan kabar rumah sekarang masuk ke sini juga.\n\nKirim /stop kalau mau berhenti.",
    notLinked: "Oke, tidak jadi disambungkan.",
    linkOld: "Link ini sudah tidak berlaku. Buat yang baru di pengaturan {name}: {url}",
    taken:
      "Telegram ini sudah tersambung ke akun {name} yang lain. Kirim /stop di sini untuk memutuskannya, lalu coba lagi.",
    stranger: "Halo! Telegram ini belum tersambung ke {name}. Sambungkan lewat pengaturan di aplikasi: {url}",
    strangerShort: "Telegram ini tidak tersambung lagi.",
    help: "Aku cuma mengirim pengingat dan kabar rumah, jadi pesan di sini tidak dibaca siapa pun.\n\nMau berhenti? Kirim /stop. Pengaturan lainnya ada di {name}: {url}",
    stopped:
      "Sudah diputuskan. Tidak ada lagi pengingat yang masuk ke sini. Kalau berubah pikiran, sambungkan lagi lewat {name}: {url}",
    failed: "Belum berhasil. Coba lagi sebentar lagi.",
    undone: "Sudah dibatalkan.",
    said: {
      done: "Dicatat beres hari ini.",
      claim: "Oke, kamu yang urus.",
      release: "Oke, yang lain diingatkan lagi.",
      snooze: "Oke, besok diingatkan lagi.",
    },
    saidNoAmount: "Dicatat beres hari ini. Nominalnya bisa kamu isi di aplikasi.",
    day: {
      nothingLeft: "Tidak ada lagi yang perlu kamu urus di sini",
      choose: "Mau tandai yang mana?",
      which: "Yang ini: {thing}",
      done: "beres",
      skipped: "dilewati",
      mine: "kamu yang urus",
      theirs: "diurus {person}",
      somebody: "orang lain",
      quiet: "diingatkan lagi {day}",
      markDone: "Sudah beres",
      claim: "Saya urus",
      release: "Batal urus",
      snooze: "Ingatkan besok",
      undo: "Batalkan yang barusan",
      back: "Kembali ke daftar",
      open: "Lihat di {name}: {url}",
    },
  },
} as const;
