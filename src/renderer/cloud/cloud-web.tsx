import type { CloudView } from "../../shared/bridge-contract.ts";
import { invoke } from "../bridge/bridge-client.ts";
import { Button } from "../ui/button.tsx";
import { Row, type Ask } from "./cloud-card.tsx";

function Deploy({ name, busy, ask }: { name: string; busy: boolean; ask: Ask }) {
  const first = name === "Deploy";
  return (
    <Button
      variant={first ? "primary" : "secondary"}
      size={first ? "default" : "small"}
      disabled={busy}
      testId="cloud-deploy"
      onClick={() => {
        ask(() => invoke("cloud.deploy", {}));
      }}
    >
      {name}
    </Button>
  );
}

export function CloudWebApp({
  view,
  busy,
  ask,
  onLink,
}: {
  view: CloudView;
  busy: boolean;
  ask: Ask;
  onLink: (address: string, description: string) => void;
}) {
  const { base, problem, web, working } = view;
  const held = busy || working !== null;
  const failed = problem?.job === "web" && (
    <Row
      testId="cloud-web-problem"
      pixel="needs-you"
      name="That didn't finish"
      detail={problem.text}
    />
  );
  if (working === "web") {
    return (
      <Row
        pixel="working"
        name="Deploying the web app"
        detail="Satellite checks that your Vercel login guards it. You can leave Settings."
      />
    );
  }
  if (web.state === "closed" || (web.state === "none" && base.state !== "ready")) {
    return (
      <>
        <Row name="Opens once the base sandbox is set up. It keeps working copies on and lets quiet ones sleep while this computer is off." />
        {failed}
      </>
    );
  }
  switch (web.state) {
    case "reading":
      return (
        <>
          <Row pixel="idle" name="Checking the web app" />
          {failed}
        </>
      );
    case "unread":
      return (
        <>
          <Row
            testId="cloud-web-unread"
            pixel="needs-you"
            name="Satellite couldn't read the web app"
            detail={web.problem}
          >
            <Button
              variant="secondary"
              size="small"
              disabled={busy}
              testId="cloud-web-again"
              onClick={() => {
                ask(() => invoke("cloud.state", { look: true }));
              }}
            >
              Check again
            </Button>
            {base.state === "ready" && <Deploy name="Deploy again" busy={held} ask={ask} />}
          </Row>
          {failed}
        </>
      );
    case "none":
      return (
        <>
          <Row
            testId="cloud-web-none"
            name="Deploy the web app"
            detail="It keeps working copies on and lets quiet ones sleep while this computer is off. It goes into your own Vercel project, behind your Vercel login."
          >
            <Deploy name="Deploy" busy={held} ask={ask} />
          </Row>
          {failed}
        </>
      );
    case "ready":
      return (
        <>
          <Row
            testId="cloud-web-ready"
            pixel={web.guarded ? "ready" : "needs-you"}
            name={
              web.guarded ? "The web app is on" : "The web app isn't fully behind your Vercel login"
            }
            detail={
              web.guarded
                ? `${new URL(web.address).host}, open only to people on your team who are signed in to Vercel.${web.current ? "" : " Update puts this Satellite's version in its place."}`
                : "Turn on Vercel Authentication for every address and remove any share link, bypass key or exception on vercel.com, under Deployment Protection. Deploying again turns the first one on for you."
            }
          >
            {(!web.guarded || !web.current) && (
              <Deploy name={web.guarded ? "Update" : "Deploy again"} busy={held} ask={ask} />
            )}
            <Button
              variant="secondary"
              size="small"
              testId="cloud-web-open"
              onClick={() => {
                onLink(web.address, "Your Satellite web app, in your own Vercel project.");
              }}
            >
              Open
            </Button>
          </Row>
          {failed}
        </>
      );
  }
}
