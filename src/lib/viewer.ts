import { cache } from "react";
import { auth } from "@/auth";
import type { ViewerSession } from "@/components/providers/UserContextProvider";

export const getViewer = cache(async (): Promise<ViewerSession | null> => {
  try {
    const session = await auth();
    if (!session?.user?.id) return null;
    return {
      id: session.user.id,
      username: session.user.username,
      tier: session.user.tier,
      isModerator: session.user.isModerator === true,
    };
  } catch {
    return null;
  }
});
