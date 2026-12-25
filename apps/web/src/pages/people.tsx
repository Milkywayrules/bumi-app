import type { ClaimState, Home, Member } from "@app/contract";
import { Button, ButtonLink } from "@app/ui";
import { Link, useLoaderData, useRouteContext, useRouter } from "@tanstack/react-router";
import { type ReactNode, useState } from "react";
import { useTranslations } from "use-intl";
import { api } from "../api.ts";
import { Heading, Page } from "../page.tsx";
import { InviteDialog } from "../parts/invite-dialog.tsx";
import { Ownership, Successor } from "../parts/ownership.tsx";
import { SureDialog } from "../parts/sure-dialog.tsx";
import { homeZone, phoneZone, todayAt, useWords } from "../say.ts";
import { Trouble, useSave } from "../work.tsx";

type Step = "makeOwner" | "stepDown" | "remove" | "leave";
type Ending = "close" | "closeNow";

/** Who lives in a home. Everybody sees the names, and an owner opens and closes the door. */
export function People() {
  const { session } = useRouteContext({ from: "/inside" });
  const { members, invitations, claim } = useLoaderData({ from: "/inside/settings/people" });
  const home = session.home!; // The route sends away somebody without a home.
  return (
    <List
      key={home.id}
      home={home}
      myId={session.me.id}
      members={members}
      invitations={invitations}
      claim={claim}
    />
  );
}

function List({
  home,
  myId,
  members,
  invitations,
  claim,
}: {
  home: Home;
  myId: string;
  members: Member[];
  claim: ClaimState;
  invitations: { id: string; expiresAt: string }[];
}) {
  const t = useTranslations("people");
  const [asked, setAsked] = useState<{ step: Step; member: Member } | null>(null);
  // A home that is closing can only be read, so nobody comes in and no role changes.
  const iOwn = home.role === "owner" && !home.erasedOn;
  const waiting = members.filter(({ state }) => state === "waiting");
  const atHome = members.filter(({ state }) => state === "at_home");
  const owners = atHome.filter(({ role }) => role === "owner").length;
  const nameOf = (member: Member) => member.name ?? t("noName");

  const button = (step: Step, member: Member) => (
    <Button
      look="quiet"
      aria-describedby={`person-${member.personId}`}
      onClick={() => setAsked({ step, member })}
    >
      {t(`${step}.action`)}
    </Button>
  );
  return (
    <Page title={t("title")}>
      <p className="mt-3 text-lg text-ink-quiet">{home.name}</p>
      <div className="mt-6 grid max-w-2xl gap-8">
        {iOwn && waiting.length > 0 && <Door homeId={home.id} waiting={waiting} nameOf={nameOf} />}
        <section className="grid gap-3">
          <Heading>{t("here")}</Heading>
          <ul className="grid list-none gap-2">
            {atHome.map((member) => {
              const isMe = member.personId === myId;
              const role = t(`roles.${member.role}`);
              return (
                <Row
                  key={member.personId}
                  id={member.personId}
                  name={nameOf(member)}
                  detail={isMe ? t("you", { role }) : role}
                >
                  {iOwn && !isMe && member.role === "member" && (
                    <>
                      {!claim.taken && button("makeOwner", member)}
                      {button("remove", member)}
                    </>
                  )}
                  {iOwn && claim.silentOwners.includes(member.personId) && button("remove", member)}
                  {iOwn && isMe && owners > 1 && button("stepDown", member)}
                  {isMe && atHome.length > 1 && button("leave", member)}
                </Row>
              );
            })}
          </ul>
          {home.role !== "owner" && !home.erasedOn && <p className="text-ink-quiet">{t("ownerInvites")}</p>}
        </section>
        {iOwn && <Invitations home={home} invitations={invitations} />}
        {!home.erasedOn && <Ownership home={home} myId={myId} claim={claim} />}
        {iOwn && !claim.taken && atHome.some(({ role }) => role === "member") && (
          <Successor home={home} members={atHome.filter(({ role }) => role === "member")} />
        )}
        <NewHomeOffer home={home} />
        {/* Until the owner from before cannot take it back any more, nobody can close it. */}
        {home.role === "owner" && !claim.taken && <End home={home} isAlone={members.length === 1} />}
      </div>
      {asked && <Sure {...asked} name={nameOf(asked.member)} home={home} onClose={() => setAsked(null)} />}
    </Page>
  );
}

function Row({
  id,
  name,
  detail,
  children,
}: {
  id: string;
  name: string;
  detail: string;
  children: ReactNode;
}) {
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-3 rounded-card bg-raised p-3.5">
      <span className="grid flex-[1_1_10rem] leading-snug">
        <span id={`person-${id}`} className="text-lg font-bold wrap-anywhere">
          {name}
        </span>
        <span className="text-ink-quiet">{detail}</span>
      </span>
      <span className="flex flex-wrap gap-2 empty:hidden">{children}</span>
    </li>
  );
}

function Door({
  homeId,
  waiting,
  nameOf,
}: {
  homeId: string;
  waiting: Member[];
  nameOf: (member: Member) => string;
}) {
  const t = useTranslations("people");
  const { busy, problem, save } = useSave();
  return (
    <section className="grid gap-3">
      <Heading>{t("door")}</Heading>
      <p>{t("doorText")}</p>
      <ul className="grid list-none gap-2">
        {waiting.map((member) => {
          const { personId } = member;
          const name = nameOf(member);
          return (
            <Row
              key={personId}
              id={personId}
              name={name}
              detail={t(member.livedHere ? "wantsBack" : "wants")}
            >
              <Button
                disabled={busy}
                aria-describedby={`person-${personId}`}
                onClick={() => void save(() => api.approveMember(homeId, personId), t("letInDone", { name }))}
              >
                {t("letIn")}
              </Button>
              <Button
                look="quiet"
                disabled={busy}
                aria-describedby={`person-${personId}`}
                onClick={() => void save(() => api.leaveHome(homeId, personId), t("refused", { name }))}
              >
                {t("refuse")}
              </Button>
            </Row>
          );
        })}
      </ul>
      <Trouble problem={problem} />
    </section>
  );
}

function Invitations({
  home,
  invitations,
}: {
  home: Home;
  invitations: { id: string; expiresAt: string }[];
}) {
  const t = useTranslations("people");
  const words = useWords();
  const router = useRouter();
  const [token, setToken] = useState<string | null>(null);
  const { busy, problem, run, save } = useSave();
  const invite = () =>
    run(async () => {
      setToken((await api.invite(home.id)).token);
      await router.invalidate();
    });
  return (
    <section className="grid gap-3">
      <Heading>{t("invitations")}</Heading>
      <p>{t("invitationsText")}</p>
      <div>
        <Button icon="plus" disabled={busy} onClick={() => void invite()}>
          {t("invite")}
        </Button>
      </div>
      {invitations.length > 0 && (
        <ul className="grid list-none gap-2">
          {invitations.map(({ id, expiresAt }) => (
            <Row
              key={id}
              id={id}
              name={t("invitation")}
              detail={t("until", { day: words.day(todayAt(phoneZone() ?? homeZone(), new Date(expiresAt))) })}
            >
              <Button
                look="quiet"
                disabled={busy}
                aria-describedby={`person-${id}`}
                onClick={() => void save(() => api.revokeInvitation(home.id, id), t("revoked"))}
              >
                {t("revoke")}
              </Button>
            </Row>
          ))}
        </ul>
      )}
      <Trouble problem={problem} full={t("full")} />
      {token && <InviteDialog home={home} token={token} onClose={() => setToken(null)} />}
    </section>
  );
}

/** For everybody who lives here, also while the home is closing. */
function NewHomeOffer({ home }: { home: Home }) {
  const t = useTranslations("newHome");
  return (
    <section className="grid gap-3">
      <Heading>{t("offer")}</Heading>
      <p>{t("offerText", { home: home.name })}</p>
      <div>
        <ButtonLink look="quiet" link={<Link to="/settings/new-home" />}>
          {t("action")}
        </ButtonLink>
      </div>
    </section>
  );
}

/** Closing the home, and opening it again. */
function End({ home, isAlone }: { home: Home; isAlone: boolean }) {
  const t = useTranslations("closing");
  const [asked, setAsked] = useState<Ending | null>(null);
  const { busy, problem, save } = useSave();
  const values = { home: home.name };
  if (home.erasedOn)
    return (
      <section className="grid gap-3">
        <Heading>{t("title")}</Heading>
        <p>{t("reopenText")}</p>
        <div>
          <Button
            disabled={busy}
            onClick={() => void save(() => api.reopenHome(home.id), t("reopened", values))}
          >
            {t("reopen")}
          </Button>
        </div>
        <Trouble problem={problem} />
      </section>
    );
  // Nobody else ever lived here, so nobody needs the 30 days.
  const endings: Ending[] = isAlone ? ["close", "closeNow"] : ["close"];
  return (
    <section className="grid gap-3">
      <Heading>{t("title")}</Heading>
      <p>{t("text")}</p>
      <div className="flex flex-wrap gap-2">
        {endings.map((ending) => (
          <Button key={ending} look="quiet" onClick={() => setAsked(ending)}>
            {t(`${ending}.action`)}
          </Button>
        ))}
      </div>
      {asked && (
        <SureDialog
          title={t(`${asked}.title`, values)}
          text={t(`${asked}.text`)}
          action={t(`${asked}.action`)}
          done={t(`${asked}.done`, values)}
          work={async () => {
            const { erasedOn } = await api.closeHome(home.id, asked === "closeNow");
            // Somebody can have come in since this page was opened, and then there are 30 days.
            return t(`${Date.parse(erasedOn) > Date.now() + 60_000 ? "close" : "closeNow"}.done`, values);
          }}
          onClose={() => setAsked(null)}
        />
      )}
    </section>
  );
}

function Sure({
  step,
  member: { personId },
  name,
  home,
  onClose,
}: {
  step: Step;
  member: Member;
  name: string;
  home: Home;
  onClose: () => void;
}) {
  const t = useTranslations("people");
  const work = {
    makeOwner: () => api.changeMember(home.id, personId, { role: "owner" }),
    stepDown: () => api.changeMember(home.id, personId, { role: "member" }),
    remove: () => api.leaveHome(home.id, personId),
    leave: () => api.leaveHome(home.id, personId),
  }[step];
  const values = { name, home: home.name };
  return (
    <SureDialog
      title={t(`${step}.title`, values)}
      text={t(`${step}.text`, values)}
      action={t(`${step}.action`)}
      done={t(`${step}.done`, values)}
      work={work}
      onClose={onClose}
    />
  );
}
