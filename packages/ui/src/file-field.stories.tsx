import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { FileField } from "./file-field.tsx";

const meta = {
  component: FileField,
  args: {
    label: "Foto bukti bayar",
    help: "Boleh menyusul nanti.",
    accept: "image/*,application/pdf",
    choose: "Pilih foto atau PDF",
    change: "Ganti",
    file: null,
    onChange: () => undefined,
  },
  render: function Render(args) {
    const [file, setFile] = useState(args.file);
    return <FileField {...args} file={file} onChange={setFile} />;
  },
} satisfies Meta<typeof FileField>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Empty: Story = {};
export const Chosen: Story = {
  args: { file: new File([], "struk-listrik-januari-yang-difoto-dari-hp-di-minimarket.jpg") },
};
export const Refused: Story = { args: { error: "Jenis file ini tidak bisa dipakai." } };
