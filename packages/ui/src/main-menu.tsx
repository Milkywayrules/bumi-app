import { useRender } from "@base-ui/react/use-render";
import { Icon, type IconName } from "./icon.tsx";

export type MenuPlace = { icon: IconName; label: string; link: useRender.RenderProp };

type AddProps = {
  /** One short word. On a phone it has room for about seven letters. */
  label: string;
  onClick: () => void;
  /** The name by which a step of `Tour` finds it. */
  tour?: string;
};

type Props = {
  label: string;
  /** Four places. The button to add something stands between the second and the third. */
  places: readonly [MenuPlace, MenuPlace, MenuPlace, MenuPlace];
  add: AddProps;
};

/**
 * On a phone it stays at the bottom, within reach of one thumb. On a wide screen it stands at the side.
 * The link of the place where the person is has `aria-current="page"`, which the router sets by itself.
 */
export function MainMenu({ label, places, add }: Props) {
  const [first, second, third, fourth] = places;
  return (
    <nav
      aria-label={label}
      className="fixed inset-x-0 bottom-0 z-30 border-t border-hairline bg-paper pb-[env(safe-area-inset-bottom)] md:sticky md:inset-x-auto md:top-0 md:bottom-auto md:h-dvh md:w-56 md:border-0 md:bg-sunken md:p-4"
    >
      <ul className="grid list-none grid-cols-[1fr_1fr_min(4.5rem,20vw)_1fr_1fr] items-center px-1 py-1.5 md:flex md:flex-col md:items-stretch md:gap-1 md:p-0">
        <Place {...first} />
        <Place {...second} />
        <li className="grid place-items-center md:hidden">
          <Add {...add} />
        </li>
        <Place {...third} />
        <Place {...fourth} />
        {/* Again, and not only moved, so that the Tab key follows what is seen. */}
        <li className="mt-4 hidden md:block">
          <Add {...add} />
        </li>
      </ul>
    </nav>
  );
}

function Add({ label, onClick, tour }: AddProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      data-tour={tour}
      className="-mt-4 flex size-[min(4rem,18vw)] cursor-pointer flex-col items-center justify-center rounded-scene bg-action text-[min(0.75rem,3.4vw)] leading-none font-bold text-on-action transition-transform duration-150 hover:bg-action-hover active:scale-[0.97] md:mt-0 md:h-12 md:w-full md:flex-row md:gap-2 md:rounded-control md:text-base"
    >
      <Icon name="plus" className="size-[min(1.25rem,6vw)] md:size-5" />
      {label}
    </button>
  );
}

function Place({ icon, label, link }: MenuPlace) {
  const inside = useRender({
    defaultTagName: "a",
    render: link,
    props: {
      className:
        "flex min-h-13 flex-col items-center justify-center gap-0.5 rounded-control px-0.5 text-center leading-tight text-[min(0.8125rem,3.6vw)] font-semibold text-ink-quiet aria-[current=page]:font-extrabold aria-[current=page]:text-ink md:flex-row md:justify-start md:gap-3 md:px-3 md:text-base md:text-ink md:hover:bg-raised md:aria-[current=page]:bg-raised",
      children: (
        <>
          <Icon name={icon} className="size-[min(1.5rem,7vw)] md:size-6" />
          {label}
        </>
      ),
    },
  });
  return <li>{inside}</li>;
}
