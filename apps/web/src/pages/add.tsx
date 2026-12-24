import { useSearch } from "@tanstack/react-router";
import { useTranslations } from "use-intl";
import { Page } from "../page.tsx";
import { ChooseBill } from "../parts/choose-bill.tsx";

export function Add() {
  const t = useTranslations("add");
  const { on } = useSearch({ from: "/inside/add" });
  return (
    <Page title={t("title")}>
      <ChooseBill on={on} />
    </Page>
  );
}
