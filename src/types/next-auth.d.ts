import type { DefaultSession } from "next-auth";
import type { VerificationTier } from "@db/schema";

declare module "next-auth" {
  interface Session {
    user: {
      id: string;
      tier: VerificationTier;
      username: string;
      isModerator: boolean;
    } & DefaultSession["user"];
  }
}
