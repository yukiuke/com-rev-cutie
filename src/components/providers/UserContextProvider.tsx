"use client";

import { createContext, useContext, useEffect, useState } from "react";
import type { CpuArch, TargetOs, UserRole, VerificationTier } from "@db/schema";

export interface ViewerSession {
  id: string;
  username: string;
  tier: VerificationTier;
  role: UserRole;
}

interface UserContextValue {
  os: TargetOs | null;
  arch: CpuArch | null;
  session: ViewerSession | null;
}

const UserContext = createContext<UserContextValue>({ os: null, arch: null, session: null });

interface UADataLike {
  platform?: string;
  getHighEntropyValues?: (hints: string[]) => Promise<{ architecture?: string; bitness?: string }>;
}

export function detectOs(ua: string, platform = ""): TargetOs {
  const s = `${platform} ${ua}`.toLowerCase();
  if (s.includes("android")) return "android";
  if (s.includes("win")) return "windows";
  if (s.includes("mac") && !s.includes("iphone") && !s.includes("ipad")) return "macos";
  if (s.includes("linux") || s.includes("cros") || s.includes("steam")) return "linux_steamos";
  return "other";
}

function detectArch(ua: string, hinted?: string): CpuArch {
  const s = `${hinted ?? ""} ${ua}`.toLowerCase();
  if (/arm|aarch64/.test(s)) return "arm64";
  if (/x86|x64|amd64|win64|wow64|intel/.test(s)) return "x86_64";
  return "other";
}

export function UserContextProvider({
  session,
  children,
}: {
  session: ViewerSession | null;
  children: React.ReactNode;
}) {
  const [env, setEnv] = useState<{ os: TargetOs | null; arch: CpuArch | null }>({ os: null, arch: null });

  useEffect(() => {
    const nav = navigator as Navigator & { userAgentData?: UADataLike };
    const ua = nav.userAgent;
    const os = detectOs(ua, nav.userAgentData?.platform);
    setEnv({ os, arch: detectArch(ua) });
    nav.userAgentData
      ?.getHighEntropyValues?.(["architecture"])
      .then((v) => setEnv({ os, arch: detectArch(ua, v.architecture) }))
      .catch(() => {});
  }, []);

  return <UserContext.Provider value={{ ...env, session }}>{children}</UserContext.Provider>;
}

export function useUserContext() {
  return useContext(UserContext);
}
