import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { Button } from "./button.tsx";
import { DateCard, DateShelf } from "./date-card.tsx";
import { MainMenu } from "./main-menu.tsx";
import { Scene } from "./scene.tsx";
import { Tour } from "./tour.tsx";

const meta = {
  component: Tour,
  parameters: { layout: "fullscreen" },
  args: {
    steps: [
      {
        target: "first",
        title: "Yang paling mendesak dulu",
        text: "Kartu besar ini selalu berisi satu hal yang harus diurus duluan.",
      },
      {
        target: "gone",
        title: "Bagian yang tidak ada",
        text: "Langkah ini dilewati, karena tidak ada yang bisa ditunjuk.",
      },
      {
        target: "next",
        title: "Lalu yang berikutnya",
        text: "Angka besarnya itu tanggal, atau sisa kilometer. Geser untuk lihat yang lain.",
      },
      {
        target: "calendar",
        title: "Lihat di kalender",
        text: "Semua tanggal penting dalam satu bulan, lengkap dengan gambarnya.",
      },
      {
        target: "add",
        title: "Catat apa saja dari sini",
        text: "Tagihan, kendaraan, sampai servis AC. Tur ini bisa diulang dari halaman Rumah.",
      },
    ],
    labels: {
      next: "Lanjut",
      back: "Kembali",
      skip: "Lewati",
      finish: "Selesai",
      progress: (step, of) => `${step} dari ${of}`,
    },
    onEnd: () => {},
  },
  render: function Home(args) {
    const [runs, setRuns] = useState(true);
    return (
      <div className="md:flex">
        <MainMenu
          label="Menu utama"
          places={[
            { icon: "home", label: "Beranda", link: <a href="#home" aria-current="page" /> },
            { icon: "calendar", label: "Kalender", link: <a href="#calendar" data-tour="calendar" /> },
            { icon: "list", label: "Semua", link: <a href="#all" /> },
            { icon: "people", label: "Rumah", link: <a href="#household" /> },
          ]}
          add={{ label: "Catat", onClick: () => {}, tour: "add" }}
        />
        <main className="grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)] gap-6 p-4 pb-28">
          <div data-tour="first">
            <Scene
              item="water"
              title={<h1>Air telat 4 hari</h1>}
              detail="Tagihan bulanan"
              actions={<Button look="scene">Sudah dibayar</Button>}
            />
          </div>
          <div data-tour="next">
            <DateShelf label="Tanggal berikutnya">
              <DateCard item="gatehouse" name="IPL" number={28} unit="Desember" link={<a href="#ipl" />} />
              <DateCard item="router" name="Internet" number={5} unit="Januari" link={<a href="#net" />} />
            </DateShelf>
          </div>
          <div>
            <Button look="quiet" onClick={() => setRuns(true)}>
              Ulangi tur
            </Button>
          </div>
        </main>
        {runs && <Tour {...args} onEnd={() => setRuns(false)} />}
      </div>
    );
  },
} satisfies Meta<typeof Tour>;
export default meta;

export const OnTheFirstPage: StoryObj<typeof meta> = {};
