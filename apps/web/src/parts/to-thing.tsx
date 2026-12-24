import { Link, useRouteContext } from "@tanstack/react-router";

/** Leads to the page of a thing, also of one that only this person sees. */
export function useToThing() {
  const { session } = useRouteContext({ from: "__root__" });
  return (homeId: string, thingId: string) => (
    <Link
      to="/things/$thingId"
      params={{ thingId }}
      search={homeId === session?.personal?.id ? { private: true } : {}}
    />
  );
}
