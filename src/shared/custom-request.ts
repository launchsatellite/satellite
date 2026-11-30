const safeStart = /^[\p{L}\p{N}]/u;

export function customRequestProblem(
  name: string,
  takesMessage: boolean,
  request: string,
): string | undefined {
  if (!takesMessage) {
    return `${name} has no command that starts with a message. Clear the request, or add that command in Settings.`;
  }
  return safeStart.test(request)
    ? undefined
    : `Start the request with a letter or a number, so ${name} can't read it as an option.`;
}
