"use server";

import { APIError } from "better-auth/api";
import { refresh, revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { isCountryCode } from "@/config/countries";
import { getRegion } from "@/config/region";
import { routing, type Locale } from "@/i18n/routing";
import { auth } from "@/server/auth";
import { AccessError, assertCan, requireOrgContext } from "@/server/org-context";
import { invitableRoles } from "@/server/permissions";
import { orgPlan, seatsUsed } from "@/server/billing/plans";
import { catalogRepo } from "@/server/catalog";
import { projectRepo } from "@/server/projects";

export type ActionState = { error?: "generic" | "forbidden" | "invalid" | "seats"; ok?: string } | undefined;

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
  const locale = localeOf(form);
  let target: string;
  try {
    const ctx = await requireOrgContext();
    const project = await projectRepo(ctx).create({
      name: form.get("name"),
      kind: form.get("kind") ?? undefined,
    });
    // A single apartment opens straight in its workspace.
    target =
      project.kind === "single" && project.units[0]
        ? `/${locale}/app/units/${project.units[0].id}`
        : `/${locale}/app/projects/${project.id}`;
  } catch (error) {
    return fail(error);
  }
  redirect(target);
}

/** Runs a catalog change and refreshes the page it was made on. */
async function catalogAction(run: (repo: ReturnType<typeof catalogRepo>) => Promise<unknown>) {
  try {
    const result = await run(catalogRepo(await requireOrgContext()));
    if (result === null) return { error: "invalid" } satisfies ActionState;
  } catch (error) {
    return fail(error);
  }
  refresh();
  return { ok: "created" } satisfies ActionState;
}

export async function createBuildingAction(_: ActionState, form: FormData): Promise<ActionState> {
  return catalogAction((repo) => repo.createBuilding(Object.fromEntries(form)));
}

export async function createFloorsAction(_: ActionState, form: FormData): Promise<ActionState> {
  return catalogAction((repo) => repo.createFloors(Object.fromEntries(form)));
}

export async function createUnitAction(_: ActionState, form: FormData): Promise<ActionState> {
  return catalogAction((repo) => repo.createUnit(Object.fromEntries(form)));
}

export async function createRoomAction(_: ActionState, form: FormData): Promise<ActionState> {
  return catalogAction((repo) => repo.createRoom(Object.fromEntries(form)));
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
    const [{ seats }, used] = await Promise.all([orgPlan(ctx.organizationId), seatsUsed(ctx.organizationId)]);
    if (used >= seats) return { error: "seats" };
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
