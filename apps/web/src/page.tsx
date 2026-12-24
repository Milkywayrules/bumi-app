import { brand } from "@app/contract";
import { useLocation } from "@tanstack/react-router";
import { type ReactNode, useEffect, useRef } from "react";

let firstPage = true;

/**
 * The title of a page. After a change of page the focus goes to it. `tab` is for a title that names a bill:
 * the browser keeps the names of tabs in its history, also after somebody signs out.
 */
export function PageTitle({ title, tab = title }: { title: string; tab?: string }) {
  const heading = useRef<HTMLHeadingElement>(null);
  const { pathname } = useLocation();

  useEffect(() => {
    // When the app opens, the browser already starts at the top, where the skip link is.
    if (!firstPage) heading.current?.focus({ preventScroll: true });
    firstPage = false;
  }, [pathname]);

  return (
    <>
      <title>{`${tab} · ${brand.name}`}</title>
      <h1
        ref={heading}
        tabIndex={-1}
        className="type-display text-4xl leading-none wrap-anywhere md:text-5xl"
      >
        {title}
      </h1>
    </>
  );
}

export function Page({ title, children }: { title: string; children: ReactNode }) {
  return (
    <>
      <PageTitle title={title} />
      {children}
    </>
  );
}

export const Heading = ({ children }: { children: ReactNode }) => (
  <h2 className="type-display text-2xl leading-tight">{children}</h2>
);
