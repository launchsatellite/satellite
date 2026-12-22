import type { ReactNode } from "react";
import { visibleText } from "../shared/visible-text.ts";
import { CommandButton } from "../renderer/commands/commands-context.tsx";
import { Button } from "../renderer/ui/button.tsx";
import type { WebProblem } from "./web-api-client.ts";

function Centred({
  testId,
  title,
  text,
  children,
}: {
  testId: string;
  title: string;
  text: string;
  children?: ReactNode;
}) {
  return (
    <div className="grid flex-1 grid-rows-[minmax(24px,2fr)_auto_minmax(24px,3fr)] justify-items-center overflow-y-auto p-6 text-center">
      <div
        role="status"
        data-testid={testId}
        className="row-start-2 flex max-w-[480px] flex-col items-center gap-2"
      >
        <h1 className="text-[16px] font-semibold">{title}</h1>
        <p className="text-[14px] [overflow-wrap:anywhere] text-fg2">{text}</p>
        {children !== undefined && <div className="mt-4">{children}</div>}
      </div>
    </div>
  );
}

function Reload({
  size,
  testId,
  children,
}: {
  size: "small" | "large";
  testId: string;
  children: string;
}) {
  return (
    <Button
      size={size}
      testId={testId}
      onClick={() => {
        location.reload();
      }}
    >
      {children}
    </Button>
  );
}

export function LoginEnded() {
  return (
    <Centred
      testId="web-login-ended"
      title="Your Vercel login ended"
      text="Sign in again to see your cloud copies."
    >
      <Reload size="large" testId="web-sign-in">
        Sign in again
      </Reload>
    </Centred>
  );
}

export function WebClosed({
  message,
  canAsk,
  onAgain,
}: {
  message: string;
  canAsk: boolean;
  onAgain: () => void;
}) {
  return (
    <Centred testId="web-closed" title="The web app is closed" text={visibleText(message)}>
      <Button size="large" testId="web-again" disabled={!canAsk} onClick={onAgain}>
        Try again
      </Button>
    </Centred>
  );
}

export function NoCopies() {
  return (
    <Centred
      testId="web-empty"
      title="No cloud copies yet"
      text="Add a project from GitHub here, or from its menu in Satellite on your computer."
    >
      <CommandButton command="project.add" size="large" icon="plus" testId="web-empty-add" />
    </Centred>
  );
}

function ActionBanner({ testId, children }: { testId: string; children: ReactNode }) {
  return (
    <div
      role="status"
      data-testid={testId}
      className="flex flex-none flex-wrap items-center justify-center gap-3 border-b border-line bg-side px-4 py-2 text-[12px] text-fg2"
    >
      {children}
    </div>
  );
}

export function LoginBanner() {
  return (
    <ActionBanner testId="web-login-banner">
      Your Vercel login ended. Open terminals keep working.
      <Reload size="small" testId="web-sign-in">
        Sign in again
      </Reload>
    </ActionBanner>
  );
}

export function UpdatedBanner() {
  return (
    <ActionBanner testId="web-updated">
      The web app was updated.
      <Reload size="small" testId="web-reload">
        Reload
      </Reload>
    </ActionBanner>
  );
}

export function ProblemBanner({ problem }: { problem: WebProblem }) {
  if (problem.kind === "login" || problem.kind === "closed") return null;
  return (
    <p
      role="status"
      data-testid="web-banner"
      className="flex-none border-b border-line bg-side px-4 py-2 text-center text-[12px] text-fg2"
    >
      {problem.kind === "limit"
        ? "Vercel asks for a pause. This page updates again by itself."
        : `${visibleText(problem.message)} Satellite keeps trying.`}
    </p>
  );
}
