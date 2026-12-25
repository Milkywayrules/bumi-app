import { brand, type Day } from "@app/contract";
import { Button, Dialog, type ItemName, PictureCard, useMessage } from "@app/ui";
import { useState } from "react";
import { useTranslations } from "use-intl";
import { useWords } from "../say.ts";

type Props = { item: ItemName; name: string; day: Day; onClose: () => void };

/** For somebody who does not use the app. An amount never gets onto the card. */
export function CardDialog({ item, name, day, onClose }: Props) {
  const t = useTranslations("card");
  const app = useTranslations("app");
  const words = useWords();
  const say = useMessage();
  const [file, setFile] = useState<File | null>(null);
  const [failed, setFailed] = useState(false);
  // A phone that can open its list of apps for text cannot always do that for a picture.
  const canShare = file !== null && navigator.canShare?.({ files: [file] });

  const share = async (picture: File) => {
    try {
      await navigator.share({ files: [picture] });
    } catch (error) {
      // Somebody who closes the list of apps, or presses twice, did not make a mistake.
      const isFine =
        error instanceof DOMException && ["AbortError", "InvalidStateError"].includes(error.name);
      if (!isFine) say({ text: t("shareFailed") });
    }
  };
  return (
    <Dialog open onOpenChange={onClose} title={t("title")} description={t("text")} closeLabel={app("close")}>
      <PictureCard
        item={item}
        title={name}
        detail={words.day(day)}
        onDrawn={(picture) => {
          setFailed(picture === null);
          setFile(
            picture && new File([picture], `${brand.name.toLowerCase()}-${day}.jpg`, { type: picture.type }),
          );
        }}
      />
      {failed && <p role="alert">{t("drawFailed")}</p>}
      <div className="grid gap-2">
        {canShare && (
          <Button wide onClick={() => void share(file)}>
            {t("share")}
          </Button>
        )}
        <Button
          wide
          look={canShare ? "quiet" : "main"}
          disabled={file === null}
          onClick={() => file && save(file)}
        >
          {t("save")}
        </Button>
      </div>
    </Dialog>
  );
}

function save(picture: File) {
  const address = URL.createObjectURL(picture);
  const link = document.createElement("a");
  link.href = address;
  link.download = picture.name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(address), 60_000); // some browsers read it only after the click
}
