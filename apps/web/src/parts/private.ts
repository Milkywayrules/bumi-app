import { useRouteContext } from "@tanstack/react-router";
import { useTranslations } from "use-intl";

/** What only this person sees says so, wherever it stands beside what everybody sees. */
export function usePrivate() {
  const onlyMe = useTranslations("private")("onlyMe");
  const personal = useRouteContext({ from: "__root__" }).session?.personal;
  const isPrivate = (homeId: string) => homeId === personal?.id;
  return { isPrivate, onlyMe, labelOf: (homeId: string) => (isPrivate(homeId) ? onlyMe : undefined) };
}
