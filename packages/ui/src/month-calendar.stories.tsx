import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { TextField } from "./field.tsx";
import { MonthCalendar } from "./month-calendar.tsx";

const meta = {
  component: MonthCalendar,
  args: {
    month: "2026-12",
    locale: "id",
    today: "2026-12-24",
    marks: {
      "2026-12-10": [{ item: "electricity", state: "done", text: "Listrik, sudah dibayar" }],
      "2026-12-20": [{ item: "water", state: "late", text: "Air, lewat 4 hari" }],
      "2026-12-28": [
        { item: "gatehouse", state: "soon", text: "IPL, 4 hari lagi" },
        { item: "scooter", state: "soon", text: "Pajak motor Bagas, 4 hari lagi" },
      ],
      "2027-01-05": [{ item: "router", state: "soon", text: "Internet, 12 hari lagi" }],
    },
    holidays: { "2026-12-25": "Hari Raya Natal", "2027-01-01": "Tahun Baru" },
    chosen: null,
    onChoose: () => {},
    onMonth: () => {},
    labels: { previous: "Bulan sebelumnya", next: "Bulan berikutnya" },
  },
  render: function Month(args) {
    const [month, setMonth] = useState(args.month);
    const [chosen, setChosen] = useState(args.chosen);
    return (
      <div className="max-w-3xl">
        <MonthCalendar {...args} month={month} chosen={chosen} onChoose={setChosen} onMonth={setMonth} />
      </div>
    );
  },
} satisfies Meta<typeof MonthCalendar>;
export default meta;
type Story = StoryObj<typeof meta>;

export const December: Story = { args: { chosen: "2026-12-20" } };
export const ChosenWithTwoBills: Story = { args: { chosen: "2026-12-28" } };
export const TodayHasABill: Story = { args: { today: "2026-12-28" } };
export const StartsOnSunday: Story = { args: { month: "2027-08" } };
export const English: Story = {
  args: { locale: "en", labels: { previous: "Previous month", next: "Next month" } },
};
export const LongText: Story = {
  args: {
    today: "2026-12-02",
    chosen: "2026-12-17",
    marks: {
      "2026-12-25": Array.from({ length: 4 }, () => ({
        item: "receipt" as const,
        state: "soon" as const,
        text: "Iuran keamanan dan kebersihan cluster Melati, 23 hari lagi",
      })),
    },
    holidays: { "2026-12-24": "Cuti Bersama Hari Raya Natal", "2026-12-25": "Hari Raya Natal" },
  },
};
/** A page may need a moment before it shows another month. */
export const ArrivesLate: Story = {
  render: function Late(args) {
    const [month, setMonth] = useState(args.month);
    return (
      <div className="grid max-w-3xl gap-4">
        <MonthCalendar {...args} month={month} onMonth={(to) => setTimeout(() => setMonth(to), 400)} />
        <TextField label="Cari tagihan" name="search" />
      </div>
    );
  },
};
