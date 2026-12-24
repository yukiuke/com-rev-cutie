import type { DefaultSession } from "next-auth";
import type { UserRole, VerificationTier } from "@db/schema";

declare module "next-auth" {
  interface Session {
    user: {
      id: string;
      tier: VerificationTier;
      username: string;
      role: UserRole;
    } & DefaultSession["user"];
  }
}
