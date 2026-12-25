import { type Home, locales, type Me } from "@app/contract";
import { Button, ButtonLink, Choice, Logo, SwitchRow, TextField } from "@app/ui";
import { Link, useLoaderData, useRouteContext, useRouter } from "@tanstack/react-router";
import { type FormEvent, type ReactNode, useState } from "react";
import { useTranslations } from "use-intl";
import { api } from "../api.ts";
import { useLanguage } from "../language.tsx";
import { Heading, Page } from "../page.tsx";
import { browserName } from "../parts/browser-name.ts";
import { DeleteAccount } from "../parts/delete-account.tsx";
import { Downloads } from "../parts/downloads.tsx";
import { AddressForAi, Programs } from "../parts/programs.tsx";
import { Push } from "../parts/push.tsx";
import { Telegram } from "../parts/telegram.tsx";
import { Waiting } from "../parts/waiting.tsx";
import { forgetPush } from "../push.ts";
import { homeZone, phoneZone, todayAt, useWords } from "../say.ts";
import { accountChanged, chooseHome } from "../session.ts";
import { Trouble, useFieldError, useSave, useWork } from "../work.tsx";

const packs = ["3d", "sticker"] as const satisfies Me["iconPack"][];
const zones = ["Asia/Jakarta", "Asia/Makassar", "Asia/Jayapura"] as const satisfies Home["timeZone"][];

export function Settings() {
  const t = useTranslations("settings");
  const { session } = useRouteContext({ from: "/inside" });
  const { me, home, homes, waiting, personal } = session;
  const mine = useTranslations("private");
  const tour = useTranslations("tour");
  const copies = useTranslations("downloads");
  const connect = useTranslations("connect");
  const { programs } = useLoaderData({ from: "/inside/settings" });
  return (
    <Page title={t("title")}>
      <div className="mt-6 grid gap-x-10 gap-y-9 md:grid-cols-2">
        <Part title={t("home")}>
          {home && homes.length > 1 && <WhichHome home={home} homes={homes} />}
          {home ? (
            <>
              {/* The rest of the home can change while somebody types its name. */}
              {home.role === "owner" && <HomeForm key={`${home.id} ${home.name}`} home={home} />}
              <Muted me={me} home={home} />
              <div className="flex flex-wrap gap-2">
                <ButtonLink look="quiet" icon="people" link={<Link to="/settings/people" />}>
                  {t("people")}
                </ButtonLink>
                <ButtonLink look="quiet" icon="clock" link={<Link to="/settings/history" />}>
                  {t("history")}
                </ButtonLink>
                <ButtonLink look="quiet" icon="bin" link={<Link to="/settings/bin" />}>
                  {t("bin")}
                </ButtonLink>
              </div>
            </>
          ) : (
            waiting.length === 0 && <p className="text-ink-quiet">{t("noHome")}</p>
          )}
          {waiting.length > 0 && <Waiting personId={me.id} homes={waiting} />}
        </Part>
        {personal && (
          <Part title={mine("title")}>
            <p className="text-ink-quiet">{mine("text")}</p>
            <div className="flex flex-wrap gap-2">
              <ButtonLink
                look="quiet"
                icon="clock"
                link={<Link to="/settings/history" search={{ private: true }} />}
              >
                {t("history")}
              </ButtonLink>
              <ButtonLink
                look="quiet"
                icon="bin"
                link={<Link to="/settings/bin" search={{ private: true }} />}
              >
                {t("bin")}
              </ButtonLink>
            </div>
          </Part>
        )}
        <Part title={t("you")}>
          <NameForm key={me.name} name={me.name ?? ""} />
        </Part>
        <Part title={t("reminders")}>
          <HowToRemind key={me.remindAt} me={me} />
        </Part>
        <Part title={t("look")}>
          <Look me={me} />
        </Part>
        <Part title={tour("again")}>
          <p className="text-ink-quiet">{tour("againText")}</p>
          <div>
            <ButtonLink look="quiet" link={<Link to="/" search={{ tour: true }} />}>
              {tour("start")}
            </ButtonLink>
          </div>
        </Part>
        <Part title={copies("title")}>
          <Downloads />
        </Part>
        <Part title={t("devices")}>
          <Devices />
        </Part>
        <Part title={connect("forAi")}>
          <AddressForAi />
        </Part>
        {programs.length > 0 && (
          <Part title={connect("list")}>
            <Programs />
          </Part>
        )}
        <Part title={t("account")}>
          <DeleteAccount />
        </Part>
      </div>
    </Page>
  );
}

const Part = ({ title, children }: { title: string; children: ReactNode }) => (
  <section className="grid content-start gap-4">
    <Heading>{title}</Heading>
    {children}
  </section>
);

const onSubmit = (work: () => void) => (event: FormEvent) => {
  event.preventDefault();
  work();
};

function WhichHome({ home, homes }: { home: Home; homes: Home[] }) {
  const t = useTranslations("settings");
  const { save } = useSave();
  return (
    <Labelled label={t("whichHome")}>
      <Choice
        label={t("whichHome")}
        options={homes.map(({ id, name }) => ({ value: id, label: name }))}
        value={home.id}
        onChange={(id) => {
          const { name } = homes.find((one) => one.id === id)!;
          void save(async () => chooseHome(id), t("homeChosen", { home: name }));
        }}
      />
    </Labelled>
  );
}

/** Of this person only. The others at home still get their reminders. */
function Muted({ me, home }: { me: Me; home: Home }) {
  const t = useTranslations("settings");
  const { busy, problem, save } = useSave();
  return (
    <>
      <SwitchRow
        label={t("fromHome")}
        detail={t("fromHomeDetail")}
        checked={!home.muted}
        disabled={busy}
        onChange={(on) => void save(() => api.changeMember(home.id, me.id, { muted: !on }))}
      />
      <Trouble problem={problem} />
    </>
  );
}

function HomeForm({ home }: { home: Home }) {
  const t = useTranslations("settings");
  const app = useTranslations("app");
  const [name, setName] = useState(home.name);
  const { busy, problem, save } = useSave();
  const wrong = useFieldError(problem);
  const { id, version } = home;
  return (
    <>
      <form
        noValidate
        onSubmit={onSubmit(() => void save(() => api.changeHome(id, { version, name })))}
        className="grid gap-3"
      >
        <TextField
          label={t("homeName")}
          name="homeName"
          autoComplete="off"
          value={name}
          onValueChange={setName}
          error={wrong("name")}
        />
        <div>
          <Button type="submit" look="quiet" disabled={busy || name.trim() === home.name}>
            {app("save")}
          </Button>
        </div>
      </form>
      <Labelled label={t("zone")}>
        <Choice
          label={t("zone")}
          options={zones.map((value) => ({ value, label: t(`zones.${value}`) }))}
          value={home.timeZone}
          onChange={(timeZone) => void save(() => api.changeHome(id, { version, timeZone }))}
        />
      </Labelled>
      {!wrong("name") && <Trouble problem={problem} />}
    </>
  );
}

function Labelled({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid gap-2">
      {/* The group below has the same name for a screen reader. */}
      <span aria-hidden="true" className="font-semibold">
        {label}
      </span>
      {children}
    </div>
  );
}

function NameForm({ name: before }: { name: string }) {
  const t = useTranslations("settings");
  const app = useTranslations("app");
  const [name, setName] = useState(before);
  const { busy, problem, save } = useSave();
  const wrong = useFieldError(problem);
  return (
    <form
      noValidate
      onSubmit={onSubmit(() => void save(() => api.changeMe({ name })))}
      className="grid gap-3"
    >
      <TextField
        label={t("name")}
        help={t("nameHelp")}
        name="name"
        autoComplete="nickname"
        value={name}
        onValueChange={setName}
        error={wrong("name")}
      />
      {!wrong("name") && <Trouble problem={problem} />}
      <div>
        <Button type="submit" look="quiet" disabled={busy || name.trim() === before}>
          {app("save")}
        </Button>
      </div>
    </form>
  );
}

function HowToRemind({ me }: { me: Me }) {
  const t = useTranslations("settings");
  const app = useTranslations("app");
  const { channels } = useLoaderData({ from: "/inside/settings" });
  const [remindAt, setRemindAt] = useState(me.remindAt);
  const { busy, problem, save } = useSave();
  const wrong = useFieldError(problem);
  const email = channels.items.find(({ kind }) => kind === "email");
  return (
    <>
      <form
        noValidate
        onSubmit={onSubmit(() => void save(() => api.changeMe({ remindAt })))}
        className="grid gap-3"
      >
        <TextField
          label={t("remindAt")}
          help={t("remindAtHelp")}
          name="remindAt"
          type="time"
          min="05:00"
          max="21:00"
          value={remindAt}
          onValueChange={setRemindAt}
          error={wrong("remindAt")}
        />
        <div>
          <Button type="submit" look="quiet" disabled={busy || remindAt === me.remindAt}>
            {app("save")}
          </Button>
        </div>
      </form>
      {email && (
        <SwitchRow
          label={t("email")}
          detail={t("emailDetail", { email: me.email })}
          checked={email.status !== "off"}
          disabled={busy}
          onChange={(on) => void save(() => api.changeChannel(email.id, on))}
        />
      )}
      {!wrong("remindAt") && <Trouble problem={problem} />}
      <Push channels={channels} />
      <Telegram />
    </>
  );
}

function Look({ me }: { me: Me }) {
  const t = useTranslations("settings");
  const app = useTranslations("app");
  const { choose } = useLanguage();
  const { problem, save } = useSave();
  return (
    <>
      <Labelled label={app("language")}>
        <Choice
          label={app("language")}
          options={locales.map((value) => ({ value, label: app(`languages.${value}`) }))}
          value={me.locale}
          onChange={(locale) =>
            void save(async () => {
              await api.changeMe({ locale });
              choose(locale);
            })
          }
        />
      </Labelled>
      <Labelled label={t("pictures")}>
        <Choice
          label={t("pictures")}
          options={packs.map((value) => ({ value, label: t(`packs.${value}`) }))}
          value={me.iconPack}
          onChange={(iconPack) => void save(() => api.changeMe({ iconPack }))}
        />
      </Labelled>
      <div className="flex items-center gap-4">
        <Logo look={me.logo} extra={me.logoExtra ?? undefined} className="size-20" />
        <div className="grid gap-2">
          <p>
            <span className="font-semibold">{t("logo")}</span>
            <br />
            <span className="text-ink-quiet">{t("logoText")}</span>
          </p>
          <div>
            <ButtonLink look="quiet" link={<Link to="/settings/logo" />}>
              {t("changeLogo")}
            </ButtonLink>
          </div>
        </div>
      </div>
      <Trouble problem={problem} />
    </>
  );
}

function Devices() {
  const t = useTranslations("settings");
  const words = useWords();
  const { devices } = useLoaderData({ from: "/inside/settings" });
  const { busy, problem, save } = useSave();
  return (
    <>
      <ul className="grid list-none gap-3">
        {devices.map(({ id, browser, seenAt, isThis }) => {
          const name = browserName(browser) ?? t("unknownDevice");
          return (
            <li key={id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
              <span>
                <span id={`device-${id}`} className="font-semibold">
                  {name}
                </span>
                <br />
                <span className="text-ink-quiet">
                  {isThis
                    ? t("thisDevice")
                    : t("seen", { day: words.day(todayAt(phoneZone() ?? homeZone(), new Date(seenAt))) })}
                </span>
              </span>
              {!isThis && (
                <Button
                  look="quiet"
                  disabled={busy}
                  aria-describedby={`device-${id}`}
                  onClick={() => void save(() => api.signOutDevice(id), t("deviceOut"))}
                >
                  {t("signOutDevice")}
                </Button>
              )}
            </li>
          );
        })}
      </ul>
      <Trouble problem={problem} />
      <SignOut many={devices.length > 1} />
    </>
  );
}

function SignOut({ many }: { many: boolean }) {
  const t = useTranslations("settings");
  const router = useRouter();
  const { busy, problem, run } = useWork();
  const leave = (work: () => Promise<void>) =>
    void run(async () => {
      await work();
      // The server has forgotten this browser already. What is left here can wait for the network.
      void forgetPush().catch(() => undefined);
      accountChanged();
      await router.navigate({ to: "/" });
      await router.invalidate();
    });
  return (
    <>
      <div className="flex flex-wrap gap-2">
        <Button look="quiet" disabled={busy} onClick={() => leave(api.signOut)}>
          {t("signOut")}
        </Button>
        {many && (
          <Button look="quiet" disabled={busy} onClick={() => leave(api.signOutAll)}>
            {t("signOutAll")}
          </Button>
        )}
      </div>
      <Trouble problem={problem} />
    </>
  );
}
