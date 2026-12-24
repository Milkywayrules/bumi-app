import { brand, type Home } from "@app/contract";
import { Button, Dialog, TextField, useMessage } from "@app/ui";
import { useTranslations } from "use-intl";
import { encode } from "uqr";

type Props = { home: Home; token: string; onClose: () => void };

/** The link is shown only now, because the server keeps no copy of its secret. */
export function InviteDialog({ home, token, onClose }: Props) {
  const t = useTranslations("people");
  const app = useTranslations("app");
  const say = useMessage();
  const link = `${location.origin}/join#${token}`;
  const words = { text: t("shareText", { home: home.name, app: brand.name }), url: link };
  const canShare = "share" in navigator;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      say({ text: t("copied") });
    } catch {
      say({ text: t("copyFailed") });
    }
  };
  return (
    <Dialog
      open
      onOpenChange={onClose}
      title={t("invite")}
      description={t("inviteText")}
      closeLabel={app("close")}
    >
      <QrCode text={link} label={t("qr")} />
      <TextField
        label={t("link")}
        help={t("linkHelp")}
        readOnly
        value={link}
        onFocus={(event) => event.target.select()}
      />
      <div className="grid gap-2">
        {canShare && (
          // Somebody who closes the list of apps did not make a mistake.
          <Button wide onClick={() => void navigator.share(words).catch(() => undefined)}>
            {t("share")}
          </Button>
        )}
        <Button wide look={canShare ? "quiet" : "main"} onClick={() => void copy()}>
          {t("copy")}
        </Button>
      </div>
    </Dialog>
  );
}

/** Dark on light in both themes, with the empty edge that cameras need. */
function QrCode({ text, label }: { text: string; label: string }) {
  const { size, data } = encode(text, { ecc: "M", border: 4 });
  const squares = data.flatMap((row, y) => row.flatMap((dark, x) => (dark ? [`M${x} ${y}h1v1h-1z`] : [])));
  return (
    <svg
      viewBox={`0 0 ${size} ${size}`}
      role="img"
      aria-label={label}
      shapeRendering="crispEdges"
      className="mx-auto w-full max-w-60 rounded-card forced-color-adjust-none"
    >
      <path fill="#fff" d={`M0 0h${size}v${size}H0z`} />
      <path fill="#000" d={squares.join("")} />
    </svg>
  );
}
