import { Button } from "@app/ui";
import { type ReactNode, useState } from "react";
import { Trouble, useWork } from "../work.tsx";

type Page<Item> = { items: Item[]; next: string | null };

/**
 * A long list, of which the page loads the first part and a button the others. A change starts again from the
 * first part. `more` is the button, with what went wrong.
 */
export function useMore<Item>(
  first: Page<Item>,
  load: (after: string) => Promise<Page<Item>>,
  label: string,
): { items: Item[]; more: ReactNode } {
  const [older, setOlder] = useState<(Page<Item> & { after: Page<Item> }) | null>(null);
  const { busy, problem, run } = useWork();
  const { items, next } = older?.after === first ? older : { items: [], next: first.next };
  const more = (
    <>
      <Trouble problem={problem} />
      {next !== null && (
        <div>
          <Button
            look="quiet"
            disabled={busy}
            onClick={() =>
              void run(async () => {
                const page = await load(next);
                setOlder({ after: first, items: [...items, ...page.items], next: page.next });
              })
            }
          >
            {label}
          </Button>
        </div>
      )}
    </>
  );
  return { items: [...first.items, ...items], more };
}
