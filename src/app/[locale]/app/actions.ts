"use server";

import { APIError } from "better-auth/api";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { isCountryCode } from "@/config/countries";
import { getRegion } from "@/config/region";
import { routing, type Locale } from "@/i18n/routing";
import { auth } from "@/server/auth";
import { AccessError, assertCan, requireOrgContext } from "@/server/org-context";
import { invitableRoles } from "@/server/permissions";
import { projectRepo } from "@/server/projects";

export type ActionState = { error?: "generic" | "forbidden" | "invalid"; ok?: string } | undefined;

function localeOf(form: FormData): Locale {
  const value = String(form.get("locale"));
  return (routing.locales as readonly string[]).includes(value) ? (value as Locale) : routing.defaultLocale;
}

function fail(error: unknown): ActionState {
  if (error instanceof AccessError && error.code === "FORBIDDEN") return { error: "forbidden" };
  if (error instanceof z.ZodError) return { error: "invalid" };
  if (error instanceof APIError && error.status === "FORBIDDEN") return { error: "forbidden" };
  console.error(error);
  return { error: "generic" };
}

function slugify(name: string) {
  const base = name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 40);
  return `${base || "workspace"}-${crypto.randomUUID().slice(0, 8)}`;
}

const orgInput = z.object({
  name: z.string().trim().min(1).max(120),
  country: z.string().refine(isCountryCode),
  billingCurrency: z.string().refine((c) => (getRegion().currencies as readonly string[]).includes(c)),
});

export async function createOrganizationAction(_: ActionState, form: FormData): Promise<ActionState> {
  const locale = localeOf(form);
  try {
    const input = orgInput.parse(Object.fromEntries(form));
    const requestHeaders = await headers();
    const org = await auth.api.createOrganization({
      body: { ...input, slug: slugify(input.name), defaultLocale: locale },
      headers: requestHeaders,
    });
    await auth.api.setActiveOrganization({ body: { organizationId: org.id }, headers: requestHeaders });
  } catch (error) {
    return fail(error);
  }
  redirect(`/${locale}/app`);
}

export async function createProjectAction(_: ActionState, form: FormData): Promise<ActionState> {
  try {
    const ctx = await requireOrgContext();
    await projectRepo(ctx).create({ name: form.get("name") });
  } catch (error) {
    return fail(error);
  }
  revalidatePath(`/${localeOf(form)}/app`);
  return { ok: "created" };
}

const inviteInput = z.object({
  email: z.email(),
  role: z.enum(invitableRoles as [string, ...string[]]),
});

export async function inviteMemberAction(_: ActionState, form: FormData): Promise<ActionState> {
  try {
    const ctx = await requireOrgContext();
    assertCan(ctx, "invitation", "create");
    const { email, role } = inviteInput.parse(Object.fromEntries(form));
    await auth.api.createInvitation({
      body: { email, role: role as "admin" | "editor" | "viewer", organizationId: ctx.organizationId },
      headers: await headers(),
    });
    revalidatePath(`/${localeOf(form)}/app/team`);
    return { ok: email };
  } catch (error) {
    return fail(error);
  }
}

export async function cancelInvitationAction(form: FormData) {
  const ctx = await requireOrgContext();
  assertCan(ctx, "invitation", "cancel");
  await auth.api.cancelInvitation({
    body: { invitationId: String(form.get("invitationId")) },
    headers: await headers(),
  });
  revalidatePath(`/${localeOf(form)}/app/team`);
}

export async function acceptInvitationAction(_: ActionState, form: FormData): Promise<ActionState> {
  const locale = localeOf(form);
  try {
    const requestHeaders = await headers();
    const result = await auth.api.acceptInvitation({
      body: { invitationId: String(form.get("invitationId")) },
      headers: requestHeaders,
    });
    if (result?.member) {
      await auth.api.setActiveOrganization({
        body: { organizationId: result.member.organizationId },
        headers: requestHeaders,
      });
    }
  } catch (error) {
    return fail(error);
  }
  redirect(`/${locale}/app`);
}

export async function signOutAction(form: FormData) {
  await auth.api.signOut({ headers: await headers() });
  redirect(`/${localeOf(form)}/sign-in`);
}
