import { useRender } from "@base-ui/react/use-render";
import type { ReactNode } from "react";

/** Where a card leads. `link` takes the link of the router: `link={<Link to="/bills/$id" … />}`. */
export type Opens = { link: useRender.RenderProp };

/** The name of a card is its link, and the link covers the whole card. Give it the corners of the card. */
export function CardLink({ link, className, children }: Opens & { className: string; children: ReactNode }) {
  return useRender({
    defaultTagName: "a",
    render: link,
    props: { className: `covers-card ${className}`, children },
  });
}
