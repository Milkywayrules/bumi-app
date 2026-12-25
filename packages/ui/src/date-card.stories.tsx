import type { Meta, StoryObj } from "@storybook/react-vite";
import { DateCard, DateShelf } from "./date-card.tsx";

const link = <a href="#bill" />;

const meta = {
  component: DateCard,
  args: { item: "gatehouse", name: "IPL", number: 28, unit: "Desember", link },
  render: (args) => (
    <DateShelf label="Tanggal berikutnya">
      <DateCard {...args} />
    </DateShelf>
  ),
} satisfies Meta<typeof DateCard>;
export default meta;
type Story = StoryObj<typeof meta>;

export const OneDate: Story = {};
export const LongText: Story = { args: { name: "Iuran keamanan cluster Melati" } };
export const Shelf: Story = {
  render: () => (
    <DateShelf label="Tanggal berikutnya">
      <DateCard item="gatehouse" name="IPL" number={28} unit="Desember" link={link} />
      <DateCard item="scooter" name="Motor Bagas" number={290} unit="km lagi" link={link} />
      <DateCard item="air-conditioner" name="AC kamar" number={2} unit="Januari" link={link} />
      <DateCard item="router" name="Internet" number={5} unit="Januari" link={link} />
    </DateShelf>
  ),
};
export const LongNameAmongOthers: Story = {
  render: () => (
    <DateShelf label="Tanggal berikutnya">
      <DateCard item="gatehouse" name="IPL" number={28} unit="Desember" link={link} />
      <DateCard item="receipt" name="Iuran keamanan cluster Melati" number={30} unit="Desember" link={link} />
      <DateCard item="router" name="Internet" number={5} unit="Januari" link={link} />
    </DateShelf>
  ),
};
