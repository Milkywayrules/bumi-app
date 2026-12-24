import { brand } from "@app/contract";
import { useLocation } from "@tanstack/react-router";
import { type ReactNode, useEffect, useRef } from "react";

let firstPage = true;

/** A page with its title. After a change of page the focus goes to the heading. */
export function Page({ title, children }: { title: string; children: ReactNode }) {
  const heading = useRef<HTMLHeadingElement>(null);
  const { pathname } = useLocation();

  useEffect(() => {
    // When the app opens, the browser already starts at the top, where the skip link is.
    if (!firstPage) heading.current?.focus();
    firstPage = false;
  }, [pathname]);

  return (
    <>
      <title>{`${title} · ${brand.name}`}</title>
      <h1 ref={heading} tabIndex={-1} className="text-3xl font-bold text-balance">
        {title}
      </h1>
      {children}
    </>
  );
}
