import { getRegion } from "@/config/region";

/** Which sign-in options are active in this deployment (safe to call at build time, no DB). */
export function authFeatures() {
  return {
    google:
      getRegion().socialProviders.includes("google") &&
      !!process.env.GOOGLE_CLIENT_ID &&
      !!process.env.GOOGLE_CLIENT_SECRET,
  };
}
