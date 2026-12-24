import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { Button } from "./button.tsx";
import { Dialog } from "./dialog.tsx";
import { TextField } from "./field.tsx";

const meta = {
  component: Dialog,
  args: {
    open: true,
    onOpenChange: () => {},
    title: "Catat tagihan baru",
    description: "Cukup nama dulu, sisanya bisa nanti.",
    closeLabel: "Tutup",
    children: (
      <>
        <TextField label="Nama tagihan" name="name" />
        <TextField label="Jumlah" name="amount" inputMode="numeric" />
        <Button wide>Simpan tagihan</Button>
      </>
    ),
  },
  render: function Opened(args) {
    const [open, setOpen] = useState(args.open);
    return (
      <>
        <Button onClick={() => setOpen(true)}>Catat</Button>
        <Dialog {...args} open={open} onOpenChange={setOpen} />
      </>
    );
  },
} satisfies Meta<typeof Dialog>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Open: Story = {};
export const LongText: Story = {
  args: {
    title: "Hapus tagihan air rumah orang tua di Yogyakarta?",
    description:
      "Riwayat pembayarannya ikut hilang untuk semua orang di rumah, dan tidak bisa dikembalikan lagi.",
    children: Array.from({ length: 9 }, (_, index) => (
      <TextField key={index} label={`Catatan yang mau disimpan dulu, nomor ${index + 1}`} />
    )),
  },
};
export const Closed: Story = { args: { open: false } };
