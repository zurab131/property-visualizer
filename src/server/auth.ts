import "server-only";
import { betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { APIError } from "better-auth/api";
import { nextCookies } from "better-auth/next-js";
import { organization } from "better-auth/plugins";
import { CONSENT_VERSION } from "@/config/legal";
import { db } from "@/server/db";
import { sendMail } from "@/server/mail";
import { buildMail, resolveMailLocale } from "@/server/mail/templates";
import { ac, roles } from "@/server/permissions";
import { recordAudit } from "@/server/audit";
import { credits, welcomeCredits } from "@/server/credits";
import { authFeatures } from "@/server/auth-features";
import { assertUserCanBeDeleted, deleteSoleMemberOrganizations } from "@/server/account";

const baseURL = process.env.BETTER_AUTH_URL ?? "http://localhost:3000";

const googleEnabled = authFeatures().google;

export const auth = betterAuth({
  baseURL,
  // Extra origins allowed to call the auth API, e.g. a Vercel preview URL (comma-separated).
  trustedOrigins: (process.env.BETTER_AUTH_TRUSTED_ORIGINS ?? "")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean),
  secret: process.env.BETTER_AUTH_SECRET,
  database: prismaAdapter(db, { provider: "postgresql" }),

  emailAndPassword: {
    enabled: true,
    requireEmailVerification: true,
    minPasswordLength: 10,
    revokeSessionsOnPasswordReset: true,
    async sendResetPassword({ user, url }) {
      const locale = resolveMailLocale((user as { locale?: string }).locale);
      await sendMail(await buildMail("reset", { to: user.email, locale, url }));
    },
  },

  emailVerification: {
    sendOnSignUp: true,
    sendOnSignIn: true,
    autoSignInAfterVerification: true,
    async sendVerificationEmail({ user, url }) {
      const locale = resolveMailLocale((user as { locale?: string }).locale);
      await sendMail(await buildMail("verify", { to: user.email, locale, url }));
    },
  },

  socialProviders: googleEnabled
    ? {
        google: {
          clientId: process.env.GOOGLE_CLIENT_ID!,
          clientSecret: process.env.GOOGLE_CLIENT_SECRET!,
        },
      }
    : {},

  user: {
    additionalFields: {
      locale: { type: "string", required: false, input: true },
      consentVersion: { type: "string", required: false, input: true },
      consentAt: { type: "date", required: false, input: false },
    },
    deleteUser: {
      enabled: true,
      async beforeDelete(user) {
        await assertUserCanBeDeleted(user.id);
        await deleteSoleMemberOrganizations(user.id);
      },
    },
  },

  session: {
    expiresIn: 60 * 60 * 24 * 30,
    updateAge: 60 * 60 * 24,
  },

  // Brute-force protection; stored in Postgres so it works across serverless instances.
  rateLimit: {
    // Automated tests create many accounts from one address. The switch only works together with
    // the test mail outbox, so a production setup with real mail always keeps the limits.
    enabled: !(process.env.DISABLE_AUTH_RATE_LIMIT === "1" && process.env.MAIL_PROVIDER === "outbox"),
    storage: "database",
    window: 60,
    max: 100,
    customRules: {
      "/sign-in/email": { window: 60, max: 5 },
      "/sign-up/email": { window: 60, max: 5 },
      "/request-password-reset": { window: 60, max: 3 },
      "/send-verification-email": { window: 60, max: 3 },
    },
  },

  databaseHooks: {
    user: {
      create: {
        async before(user, context) {
          const isSocial = context?.path?.startsWith("/callback") ?? false;
          // Email sign-up must carry explicit consent; social sign-up shows click-wrap consent on the sign-in page.
          if (!isSocial && user.consentVersion !== CONSENT_VERSION) {
            throw new APIError("BAD_REQUEST", { message: "CONSENT_REQUIRED" });
          }
          return { data: { ...user, consentVersion: CONSENT_VERSION, consentAt: new Date() } };
        },
      },
    },
    session: {
      create: {
        // Open the user's first organization automatically after sign-in.
        async before(session) {
          const membership = await db.member.findFirst({
            where: { userId: session.userId },
            orderBy: { createdAt: "asc" },
            select: { organizationId: true },
          });
          return { data: { ...session, activeOrganizationId: membership?.organizationId ?? null } };
        },
      },
    },
  },

  plugins: [
    organization({
      ac,
      roles,
      creatorRole: "owner",
      invitationExpiresIn: 60 * 60 * 24 * 7,
      requireEmailVerificationOnInvitation: true,
      cancelPendingInvitationsOnReInvite: true,
      async sendInvitationEmail({ id, email, organization: org, inviter }) {
        const locale = resolveMailLocale((inviter.user as { locale?: string }).locale);
        const url = `${baseURL}/${locale}/invite/${id}`;
        await sendMail(
          await buildMail("invite", {
            to: email,
            locale,
            url,
            values: { organization: org.name, inviter: inviter.user.name },
          }),
        );
      },
      schema: {
        organization: {
          additionalFields: {
            country: { type: "string", required: true, input: true },
            billingCurrency: { type: "string", required: true, input: true },
            areaUnit: { type: "string", required: false, input: true, defaultValue: "m2" },
            defaultLocale: { type: "string", required: false, input: true },
          },
        },
      },
      organizationHooks: {
        async afterCreateOrganization({ organization: org, user }) {
          await recordAudit({ organizationId: org.id, userId: user.id, action: "organization.create" });
          const amount = welcomeCredits();
          if (amount > 0) await credits.grant(org.id, amount, `org:${org.id}:welcome`, "welcome", user.id);
        },
        async afterCreateInvitation({ invitation, inviter }) {
          await recordAudit({
            organizationId: invitation.organizationId,
            userId: inviter.userId,
            action: "invitation.create",
            target: invitation.email,
            meta: { role: invitation.role },
          });
        },
        async afterAcceptInvitation({ member }) {
          await recordAudit({
            organizationId: member.organizationId,
            userId: member.userId,
            action: "invitation.accept",
          });
        },
      },
    }),
    // Must be last: lets server actions set auth cookies.
    nextCookies(),
  ],
});
