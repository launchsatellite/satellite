import { leftOutSentence, longPathsSentence, moreSentence } from "./change-words.ts";

interface LeftOutProps {
  more: number;
  longPaths: number;
  untrackedLeftOut: boolean;
  testId: string;
}

export function LeftOut({ more, longPaths, untrackedLeftOut, testId }: LeftOutProps) {
  return (
    <>
      {more > 0 && (
        <p data-testid={`${testId}-more`} className="px-3 pt-2 text-[12px] text-dim">
          {moreSentence(more)}
        </p>
      )}
      {longPaths > 0 && (
        <p data-testid={`${testId}-long-paths`} className="px-3 pt-2 text-[12px] text-dim">
          {longPathsSentence(longPaths)}
        </p>
      )}
      {untrackedLeftOut && (
        <p data-testid={`${testId}-left-out`} className="px-3 pt-2 text-[12px] text-dim">
          {leftOutSentence}
        </p>
      )}
    </>
  );
}
