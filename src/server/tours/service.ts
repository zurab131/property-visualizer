import "server-only";
import { randomBytes } from "node:crypto";
import { getTranslations } from "next-intl/server";
import { z } from "zod";
import { Prisma } from "@/generated/prisma/client";
import { targetStages } from "@/config/generation";
import { orgPlan, tourEntitlements } from "@/server/billing/plans";
import { routing, type Locale } from "@/i18n/routing";
import { normalizePhone } from "@/lib/phone";
import { recordAudit } from "@/server/audit";
import { db } from "@/server/db";
import { GenerationError } from "@/server/generation-error";
import { assertCan, type OrgContext } from "@/server/org-context";
import { activeStyles } from "@/server/styles";

export class TourError extends Error {
  constructor(
    public readonly code: "not_found" | "invalid_phone" | "invalid_input" | "unknown_style" | "tour_limit",
  ) {
    super(code);
  }
}

const SLUG_ALPHABET = "abcdefghijkmnpqrstuvwxyz23456789";
/** 10 characters from a 32-letter alphabet: 50 bits, not guessable, easy to read aloud. */
export function newSlug() {
  return [...randomBytes(10)].map((b) => SLUG_ALPHABET[b % 32]).join("");
}

const money = z.number().nonnegative().max(1e12).nullable();
const text = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => v || null)
    .nullable();

export const tourSettingsInput = z
  .object({
    published: z.boolean(),
    locale: z.enum(routing.locales),
    showPrice: z.boolean(),
    price: money,
    currency: z.string().length(3),
    contactName: text(100),
    contactPhone: text(40),
    contactEmail: z.union([z.literal(""), z.email().max(200)]).nullable(),
    notifyEmail: z.union([z.literal(""), z.email().max(200)]).nullable(),
    disclaimer: text(500),
  })
  .partial();

export const packageInput = z.object({
  name: z.string().trim().min(1).max(60),
  stage: z.enum(targetStages),
  style: z.string().max(60).nullable().optional(),
  furniture: z.boolean().default(true),
  price: money.optional(),
});

const packageSelect = {
  id: true,
  name: true,
  stage: true,
  style: true,
  furniture: true,
  price: true,
  position: true,
} as const;

export const tourSelect = {
  id: true,
  unitId: true,
  slug: true,
  published: true,
  locale: true,
  showPrice: true,
  price: true,
  currency: true,
  contactName: true,
  contactPhone: true,
  contactEmail: true,
  notifyEmail: true,
  disclaimer: true,
  packages: { orderBy: { position: "asc" }, select: packageSelect },
} as const;

type TourRow = Prisma.TourGetPayload<{ select: typeof tourSelect }>;

/** Plain JSON for the browser (Decimal → number). */
export function serializeTour(tour: TourRow) {
  return {
    ...tour,
    price: tour.price === null ? null : Number(tour.price),
    packages: tour.packages.map((p) => ({ ...p, price: p.price === null ? null : Number(p.price) })),
  };
}
export type TourView = ReturnType<typeof serializeTour>;

async function normalizeStyle(stage: string, style: string | null | undefined) {
  if (stage !== "finished") return null;
  const styles = await activeStyles();
  if (!style || !styles.some((s) => s.key === style)) throw new TourError("unknown_style");
  return style;
}

export function tourRepo(ctx: OrgContext) {
  const scope = { organizationId: ctx.organizationId };
  const org = () =>
    db.organization.findUniqueOrThrow({
      where: { id: ctx.organizationId },
      select: { country: true, billingCurrency: true, defaultLocale: true, plan: true },
    });
  const own = async (tourId: string) => {
    const tour = await db.tour.findFirst({ where: { ...scope, id: tourId }, select: { id: true } });
    if (!tour) throw new TourError("not_found");
    return tour;
  };

  return {
    async forUnit(unitId: string) {
      assertCan(ctx, "project", "read");
      const tour = await db.tour.findFirst({ where: { ...scope, unitId }, select: tourSelect });
      return {
        tour: tour ? serializeTour(tour) : null,
        entitlements: await tourEntitlements(ctx.organizationId),
      };
    },

    /** Creates the unit's tour (unpublished) with a starter set of finish packages. */
    async create(unitId: string) {
      assertCan(ctx, "project", "update");
      const unit = await db.unit.findFirst({
        where: { ...scope, id: unitId },
        select: { id: true, tour: true },
      });
      if (!unit) throw new GenerationError("not_found");
      if (unit.tour) return this.forUnit(unitId);
      const o = await org();
      const locale = (routing.locales as readonly string[]).includes(o.defaultLocale ?? "")
        ? (o.defaultLocale as Locale)
        : routing.defaultLocale;
      const user = await db.user.findUniqueOrThrow({ where: { id: ctx.userId }, select: { email: true } });
      const t = await getTranslations({ locale, namespace: "tourAdmin.defaults" });
      const styles = await activeStyles();
      // Prefer the style the team already renovated this unit's photos in.
      const recent = await db.generationJob.findFirst({
        where: { ...scope, operation: "renovation", status: "done", asset: { unitId } },
        orderBy: { createdAt: "desc" },
        select: { params: true },
      });
      const recentStyle = (recent?.params as { style?: string } | undefined)?.style;
      const style = styles.find((s) => s.key === recentStyle) ?? styles[0];
      const styleName = style ? ((style.names as Record<string, string>)[locale] ?? style.key) : "";
      const tour = await db.tour.create({
        data: {
          ...scope,
          unitId,
          slug: newSlug(),
          locale,
          currency: o.billingCurrency,
          notifyEmail: user.email,
          createdById: ctx.userId,
          packages: {
            create: [
              { name: t("whiteBox"), stage: "white_box", furniture: false, position: 0 },
              ...(style
                ? [
                    {
                      name: t("turnkey", { style: styleName }),
                      stage: "finished",
                      style: style.key,
                      position: 1,
                    },
                  ]
                : []),
            ],
          },
        },
        select: { id: true },
      });
      await recordAudit({ ...ctxAudit(ctx), action: "tour.create", target: `tour:${tour.id}` });
      return this.forUnit(unitId);
    },

    async update(tourId: string, input: unknown) {
      assertCan(ctx, "project", "update");
      await own(tourId);
      const data = tourSettingsInput.parse(input);
      if (data.contactPhone) {
        const phone = normalizePhone(data.contactPhone, (await org()).country);
        if (!phone) throw new TourError("invalid_phone");
        data.contactPhone = phone;
      }
      if (data.published) {
        // "Active objects" of the plan: tours published at the same time.
        const [{ publishedTours }, published] = await Promise.all([
          orgPlan(ctx.organizationId),
          db.tour.count({ where: { ...scope, published: true, id: { not: tourId } } }),
        ]);
        if (published >= publishedTours) throw new TourError("tour_limit");
      }
      if (data.contactEmail === "") data.contactEmail = null;
      if (data.notifyEmail === "") data.notifyEmail = null;
      const tour = await db.tour.update({ where: { id: tourId }, data, select: tourSelect });
      if (data.published !== undefined)
        await recordAudit({
          ...ctxAudit(ctx),
          action: data.published ? "tour.publish" : "tour.unpublish",
          target: `tour:${tourId}`,
        });
      return serializeTour(tour);
    },

    async addPackage(tourId: string, input: unknown) {
      assertCan(ctx, "project", "update");
      await own(tourId);
      const p = packageInput.parse(input);
      const last = await db.finishPackage.findFirst({ where: { tourId }, orderBy: { position: "desc" } });
      await db.finishPackage.create({
        data: {
          tourId,
          name: p.name,
          stage: p.stage,
          style: await normalizeStyle(p.stage, p.style),
          furniture: p.stage === "finished" ? p.furniture : false,
          price: p.price ?? null,
          position: (last?.position ?? -1) + 1,
        },
      });
      return this.reload(tourId);
    },

    async updatePackage(tourId: string, packageId: string, input: unknown) {
      assertCan(ctx, "project", "update");
      await own(tourId);
      const p = packageInput.parse(input);
      const { count } = await db.finishPackage.updateMany({
        where: { id: packageId, tourId },
        data: {
          name: p.name,
          stage: p.stage,
          style: await normalizeStyle(p.stage, p.style),
          furniture: p.stage === "finished" ? p.furniture : false,
          price: p.price ?? null,
        },
      });
      if (!count) throw new TourError("not_found");
      return this.reload(tourId);
    },

    async removePackage(tourId: string, packageId: string) {
      assertCan(ctx, "project", "update");
      await own(tourId);
      await db.finishPackage.deleteMany({ where: { id: packageId, tourId } });
      return this.reload(tourId);
    },

    /** New order of all packages (ids from first to last). */
    async reorder(tourId: string, input: unknown) {
      assertCan(ctx, "project", "update");
      await own(tourId);
      const ids = z.array(z.string()).max(50).parse(input);
      const existing = await db.finishPackage.findMany({ where: { tourId }, select: { id: true } });
      if (ids.length !== existing.length || !existing.every((p) => ids.includes(p.id)))
        throw new TourError("invalid_input");
      await db.$transaction(
        ids.map((id, position) => db.finishPackage.update({ where: { id }, data: { position } })),
      );
      return this.reload(tourId);
    },

    async reload(tourId: string) {
      return serializeTour(await db.tour.findUniqueOrThrow({ where: { id: tourId }, select: tourSelect }));
    },

    /**
     * Views, time and leads per finish package over the last `days` days:
     * which finishes buyers look at and which ones they send requests with.
     */
    async report(tourId: string, days = 30) {
      assertCan(ctx, "lead", "read");
      await own(tourId);
      const since = new Date(Date.now() - days * 86_400_000);
      const [sessions, perPackage, time, leads, packages] = await Promise.all([
        db.tourEvent.groupBy({ by: ["session"], where: { tourId, type: "view", createdAt: { gte: since } } }),
        db.tourEvent.groupBy({
          by: ["packageId"],
          where: { tourId, type: "package", createdAt: { gte: since } },
          _count: { _all: true },
        }),
        db.tourEvent.groupBy({
          by: ["packageId"],
          where: { tourId, type: "time", createdAt: { gte: since } },
          _sum: { value: true },
        }),
        db.lead.groupBy({
          by: ["packageId"],
          where: { tourId, createdAt: { gte: since } },
          _count: { _all: true },
        }),
        db.finishPackage.findMany({
          where: { tourId },
          orderBy: { position: "asc" },
          select: { id: true, name: true },
        }),
      ]);
      const sessionsWithPackage = await db.tourEvent.findMany({
        // The package a visitor saw: the one open on arrival (view) or one they switched to.
        where: {
          tourId,
          type: { in: ["view", "package"] },
          packageId: { not: null },
          createdAt: { gte: since },
        },
        distinct: ["session", "packageId"],
        select: { packageId: true },
      });
      const totalTime = time.reduce((s, r) => s + (r._sum.value ?? 0), 0);
      const totalLeads = leads.reduce((s, r) => s + r._count._all, 0);
      const rows = packages.map((p) => ({
        id: p.id,
        name: p.name,
        selections: perPackage.find((r) => r.packageId === p.id)?._count._all ?? 0,
        viewers: sessionsWithPackage.filter((r) => r.packageId === p.id).length,
        timeMs: time.find((r) => r.packageId === p.id)?._sum.value ?? 0,
        leads: leads.find((r) => r.packageId === p.id)?._count._all ?? 0,
      }));
      return {
        days,
        views: sessions.length,
        avgTimeMs: sessions.length ? Math.round(totalTime / sessions.length) : 0,
        leads: totalLeads,
        conversion: sessions.length ? totalLeads / sessions.length : 0,
        packages: rows,
      };
    },
  };
}

function ctxAudit(ctx: OrgContext) {
  return { organizationId: ctx.organizationId, userId: ctx.userId };
}

export const leadStatuses = ["new", "contacted", "closed"] as const;

export function leadRepo(ctx: OrgContext) {
  const scope = { organizationId: ctx.organizationId };
  return {
    async list({ tourId, take = 100 }: { tourId?: string; take?: number } = {}) {
      assertCan(ctx, "lead", "read");
      return db.lead.findMany({
        where: { ...scope, ...(tourId ? { tourId } : {}) },
        orderBy: { createdAt: "desc" },
        take,
        select: {
          id: true,
          name: true,
          phone: true,
          comment: true,
          variant: true,
          snapshotKey: true,
          locale: true,
          status: true,
          createdAt: true,
          unit: { select: { id: true, name: true, project: { select: { name: true, kind: true } } } },
        },
      });
    },
    async get(id: string) {
      assertCan(ctx, "lead", "read");
      return db.lead.findFirst({ where: { ...scope, id } });
    },
    async setStatus(id: string, input: unknown) {
      assertCan(ctx, "lead", "read");
      const { status } = z.object({ status: z.enum(leadStatuses) }).parse(input);
      const { count } = await db.lead.updateMany({ where: { ...scope, id }, data: { status } });
      if (!count) throw new TourError("not_found");
      return { id, status };
    },
  };
}
