import type { Meta, StoryObj } from "@storybook/react-vite";
import { useEffect, useRef, useState } from "react";
import { Button } from "./button.tsx";
import { Messages, useMessage } from "./message.tsx";

function Page({ text }: { text: string }) {
  const [paid, setPaid] = useState(false);
  const [undone, setUndone] = useState(0);
  const show = useMessage();
  const pay = () => {
    setPaid(true);
    show({
      text,
      undo: { label: "Batalkan", onClick: () => (setPaid(false), setUndone((times) => times + 1)) },
    });
  };
  const first = useRef(pay);
  useEffect(() => first.current(), []);
  return (
    <div className="flex flex-wrap items-center gap-3">
      <p className="w-full">{paid ? "Lunas" : "Belum dibayar"}</p>
      <p className="w-full text-ink-quiet">Dibatalkan {undone} kali</p>
      <Button onClick={pay}>Sudah dibayar</Button>
      <Button look="quiet" onClick={() => show({ text: "Pengingat tersimpan" })}>
        Simpan pengingat
      </Button>
    </div>
  );
}

const meta = {
  component: Page,
  args: { text: "Air ditandai lunas" },
  render: (args) => (
    <Messages labels={{ region: "Pesan", close: "Tutup" }}>
      <Page {...args} />
    </Messages>
  ),
} satisfies Meta<typeof Page>;
export default meta;
type Story = StoryObj<typeof meta>;

export const WithUndo: Story = {};
export const OnALongPage: Story = {
  render: (args) => (
    <Messages labels={{ region: "Pesan", close: "Tutup" }}>
      <div className="h-[300vh]">
        <Page {...args} />
      </div>
    </Messages>
  ),
};
export const LongText: Story = {
  args: { text: "Tagihan air rumah orang tua di Yogyakarta untuk bulan Desember ditandai lunas" },
};
