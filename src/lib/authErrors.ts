/** Messages for `?error=` codes from Auth.js (pages.error) and the custom Steam routes. */
const AUTH_ERROR_MESSAGE: Record<string, string> = {
  steam: "Steam sign-in couldn't be completed. Please try again.",
  steam_linked: "That Steam account is already linked to a different user.",
  OAuthAccountNotLinked: "That account is already linked to a different user.",
  AccessDenied: "Sign-in was cancelled or denied.",
  banned: "This account or network is suspended. Contact the moderators if you think this is a mistake.",
  closed: "New sign-ups are paused right now. Existing accounts can still sign in.",
  Verification: "That sign-in link has expired or was already used.",
};

export function authErrorMessage(code: string | undefined): string | undefined {
  if (!code) return undefined;
  return AUTH_ERROR_MESSAGE[code] ?? "Sign-in failed. Please try again.";
}
