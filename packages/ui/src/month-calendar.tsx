import { addDays, addInterval, type Day, daysBetween, weekday } from "@app/contract";
import { type KeyboardEvent, useEffect, useRef, useState } from "react";
import { Icon } from "./icon.tsx";
import { ItemPicture } from "./item-picture.tsx";
import type { ItemName } from "./items.ts";
import type { State } from "./status.tsx";

export type DayMark = {
  item: ItemName;
  state: State;
  /** For a screen reader, such as "Air, telat 4 hari". */
  text: string;
};

type Props = {
  /** As "2026-12". */
  month: string;
  locale: string;
  today: Day;
  /** What falls on a day, by its date. A day shows the first one and the number of the others. */
  marks: Readonly<Record<Day, readonly DayMark[]>>;
  /** Public holidays by date, with their name. */
  holidays?: Readonly<Record<Day, string>>;
  chosen: Day | null;
  onChoose: (day: Day) => void;
  onMonth: (month: string) => void;
  labels: { previous: string; next: string };
};

const steps: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };
const icons = { late: "alert", soon: "clock", done: "check" } as const;

/** One month, from Monday to Sunday. Each day is a button, and one of them is in the order of Tab. */
export function MonthCalendar(props: Props) {
  const { month, locale, today, marks, holidays = {}, chosen, onChoose, onMonth, labels } = props;
  const table = useRef<HTMLTableElement>(null);
  const wanted = useRef<Day>(null);
  const [focused, setFocused] = useState<Day | null>(null);
  const first = `${month}-01`;
  const next = addInterval(first, { n: 1, unit: "month" });
  const monday = addDays(first, 1 - weekday(first));
  const weeks = Array.from({ length: Math.ceil(daysBetween(monday, next) / 7) }, (_, week) =>
    Array.from({ length: 7 }, (_day, column) => addDays(monday, week * 7 + column)),
  );
  const write = (options: Intl.DateTimeFormatOptions) => {
    const format = new Intl.DateTimeFormat(locale, { ...options, timeZone: "UTC" });
    return (day: Day) => format.format(new Date(day));
  };
  const title = write({ month: "long", year: "numeric" })(first);
  const whole = write({ weekday: "long", day: "numeric", month: "long" });
  const short = write({ weekday: "short" });
  const long = write({ weekday: "long" });
  const inTab = [focused, chosen, today].find((day) => day?.startsWith(month)) ?? first;

  const focus = (day: Day) => table.current?.querySelector<HTMLButtonElement>(`[data-day="${day}"]`)?.focus();
  // The page may draw the other month a little later, and only then can its day take the focus.
  useEffect(() => {
    if (!wanted.current?.startsWith(month)) return;
    // Meanwhile the person may have gone somewhere else, and then the focus stays there.
    const { activeElement } = document;
    if (activeElement === document.body || table.current?.contains(activeElement)) focus(wanted.current);
    wanted.current = null;
  }, [month]);
  const move = (event: KeyboardEvent<HTMLButtonElement>, day: Day) => {
    const step = steps[event.key];
    // With one of these keys the arrow belongs to the browser, such as Alt and left for "back".
    if (!step || event.altKey || event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    const target = addDays(day, step);
    if (target.startsWith(month)) return focus(target);
    wanted.current = target;
    onMonth(target.slice(0, 7));
  };
  const turnTo = (day: Day) => {
    wanted.current = null;
    onMonth(day.slice(0, 7));
  };

  return (
    <section aria-label={title}>
      <div className="mb-2 flex flex-wrap items-center">
        <h2 aria-live="polite" className="type-display me-auto text-3xl leading-none">
          {title}
        </h2>
        <MonthButton icon="previous" label={labels.previous} onClick={() => turnTo(addDays(first, -1))} />
        <MonthButton icon="next" label={labels.next} onClick={() => turnTo(next)} />
      </div>
      <table
        ref={table}
        className="w-full table-fixed border-separate border-spacing-0.5 md:border-spacing-1"
      >
        <thead>
          <tr>
            {weeks[0]?.map((day) => (
              <th
                key={day}
                scope="col"
                className="py-1.5 text-center text-[min(0.875rem,4.6vw)] font-semibold text-ink-quiet"
              >
                <abbr title={long(day)} className="no-underline">
                  {short(day)}
                </abbr>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {weeks.map((week) => (
            <tr key={week[0]}>
              {week.map((day, column) => (
                <td key={day} className="p-0 align-top">
                  {day.startsWith(month) && (
                    <DayButton
                      day={day}
                      name={[whole(day), holidays[day], ...(marks[day] ?? []).map(({ text }) => text)]
                        .filter(Boolean)
                        .join(". ")}
                      marks={marks[day] ?? []}
                      isToday={day === today}
                      isFree={column === 6 || day in holidays}
                      isHoliday={day in holidays}
                      isChosen={day === chosen}
                      inTab={day === inTab}
                      onChoose={onChoose}
                      onMove={move}
                      onFocus={setFocused}
                    />
                  )}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

function MonthButton({
  icon,
  label,
  onClick,
}: {
  icon: "previous" | "next";
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      className="grid size-12 shrink-0 cursor-pointer place-items-center rounded-control hover:bg-sunken"
    >
      <Icon name={icon} />
    </button>
  );
}

type DayProps = {
  day: Day;
  name: string;
  marks: readonly DayMark[];
  isToday: boolean;
  isFree: boolean;
  /** Underlined, because a red number alone says nothing to someone who cannot see red. */
  isHoliday: boolean;
  isChosen: boolean;
  inTab: boolean;
  onChoose: (day: Day) => void;
  onFocus: (day: Day) => void;
  onMove: (event: KeyboardEvent<HTMLButtonElement>, day: Day) => void;
};

function DayButton({
  day,
  name,
  marks,
  isToday,
  isFree,
  isHoliday,
  isChosen,
  inTab,
  onChoose,
  onFocus,
  onMove,
}: DayProps) {
  const [first, ...others] = marks;
  let number = first ? "text-on-tint" : isFree ? "text-late" : "text-ink";
  if (isToday) number = first ? "bg-scene-action text-on-scene-action" : "bg-action text-on-action";
  return (
    <button
      type="button"
      data-day={day}
      data-item={first?.item}
      aria-current={isToday ? "date" : undefined}
      aria-pressed={isChosen}
      tabIndex={inTab ? 0 : -1}
      onClick={() => onChoose(day)}
      onFocus={() => onFocus(day)}
      onKeyDown={(event) => onMove(event, day)}
      className={`relative flex h-17 w-full cursor-pointer flex-col items-center overflow-hidden rounded-control pt-1.5 md:h-24 ${first ? "bg-tint" : "hover:bg-sunken"} ${isChosen ? "shadow-[inset_0_0_0_3px_var(--ink),inset_0_0_0_5px_var(--paper)] forced-colors:border-4" : ""}`}
    >
      <span className="sr-only">{name}</span>
      <span
        aria-hidden="true"
        className="flex flex-wrap items-center justify-center text-[min(1rem,4.7vw)] font-bold tabular-nums"
      >
        <span
          className={`min-w-[1.625em] rounded-full text-center leading-[1.625] ${number} ${isToday ? "forced-colors:border-2" : ""} ${isHoliday ? "underline decoration-2 underline-offset-3" : ""}`}
        >
          {Number(day.slice(8))}
        </span>
        {first && <Icon name={icons[first.state]} className="size-[0.875em] text-on-tint" />}
      </span>
      {first && (
        <span
          aria-hidden="true"
          className={`flex w-full items-center justify-center gap-0.5 ${isChosen ? "px-1.5" : "px-0.5"}`}
        >
          <ItemPicture item={first.item} className="max-w-9 min-w-0 md:max-w-14" />
          {others.length > 0 && (
            <span className="text-[min(0.8125rem,3.8vw)] font-bold text-on-tint">+{others.length}</span>
          )}
        </span>
      )}
    </button>
  );
}
