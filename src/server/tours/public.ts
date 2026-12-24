import "server-only";
import { createHash } from "node:crypto";
import sharp from "sharp";
import { z } from "zod";
import { CONSENT_VERSION } from "@/config/legal";
import { tourEntitlements } from "@/server/billing/plans";
import { routing, type Locale } from "@/i18n/routing";
import { isAreaUnit } from "@/lib/format";
import { formatPhone, normalizePhone } from "@/lib/phone";
import { planSchema } from "@/lib/floorplan/schema";
import { db } from "@/server/db";
import { buildLeadMail } from "@/server/mail/templates";
import { sendMail } from "@/server/mail";
import { getStorage } from "@/server/storage";
import { styleOptions } from "@/server/styles";
import { rendersByPackage } from "./renders";

/** Everything the public page needs, or null when the tour does not exist or is not published. */
export async function loadPublicTour(slug: string, locale: string) {
  const tour = await db.tour.findFirst({
    where: { slug, published: true },
    include: {
      packages: { orderBy: { position: "asc" } },
      organization: { select: { name: true, logo: true, country: true, areaUnit: true, plan: true } },
      unit: {
        select: {
          id: true,
          name: true,
          areaM2: true,
          project: { select: { name: true, kind: true } },
          floor: { select: { level: true } },
          floorPlans: { orderBy: { number: "desc" }, take: 1, select: { data: true } },
          assets: {
            where: { kind: "photo", status: "ready" },
            orderBy: { createdAt: "asc" },
            select: { id: true, originalName: true, width: true, height: true },
          },
        },
      },
    },
  });
  if (!tour) return null;
  const parsedPlan = planSchema.safeParse(tour.unit.floorPlans[0]?.data);
  const plan = parsedPlan.success && parsedPlan.data.walls.length > 0 ? parsedPlan.data : null;
  const packages = tour.packages.map((p) => ({
    id: p.id,
    name: p.name,
    stage: p.stage,
    style: p.style,
    furniture: p.furniture,
    price: p.price === null ? null : Number(p.price),
  }));
  const renders = await rendersByPackage(tour.unit.id, packages);
  const livingRooms = plan?.rooms.filter((r) => r.type === "living" || r.type === "bedroom").length ?? 0;
  return {
    id: tour.id,
    slug: tour.slug,
    locale: tour.locale,
    title:
      tour.unit.project.kind === "single"
        ? tour.unit.project.name
        : `${tour.unit.project.name} · ${tour.unit.name}`,
    organization: {
      name: tour.organization.name,
      logo: tour.organization.logo,
      country: tour.organization.country,
    },
    entitlements: await tourEntitlements(tour.organizationId),
    areaUnit: isAreaUnit(tour.organization.areaUnit) ? tour.organization.areaUnit : "m2",
    facts: {
      areaM2: tour.unit.areaM2 === null ? null : Number(tour.unit.areaM2),
      rooms: livingRooms || null,
      floor: tour.unit.floor?.level ?? null,
      price: tour.showPrice && tour.price !== null ? Number(tour.price) : null,
    },
    currency: tour.currency,
    contacts: { name: tour.contactName, phone: tour.contactPhone, email: tour.contactEmail },
    disclaimer: tour.disclaimer,
    plan,
    packages,
    renders,
    photos: tour.unit.assets.map((a) => ({
      id: a.id,
      name: a.originalName,
      width: a.width,
      height: a.height,
    })),
    styles: await styleOptions(locale),
  };
}
export type PublicTour = NonNullable<Awaited<ReturnType<typeof loadPublicTour>>>;

export class PublicTourError extends Error {
  constructor(public readonly code: "not_found" | "invalid_input" | "invalid_phone" | "too_many" | "spam") {
    super(code);
  }
}

const published = async (slug: string) => {
  const tour = await db.tour.findFirst({
    where: { slug, published: true },
    select: {
      id: true,
      organizationId: true,
      unitId: true,
      locale: true,
      currency: true,
      notifyEmail: true,
      packages: { select: { id: true, name: true, stage: true, style: true, furniture: true, price: true } },
      organization: { select: { country: true, defaultLocale: true } },
      unit: { select: { name: true, project: { select: { name: true, kind: true } } } },
    },
  });
  if (!tour) throw new PublicTourError("not_found");
  return tour;
};

// --- analytics -----------------------------------------------------------------------------------

export const eventTypes = ["view", "package", "photo", "mode", "time"] as const;
const eventsInput = z.object({
  session: z.string().regex(/^[a-z0-9]{12,32}$/),
  events: z
    .array(
      z.object({
        type: z.enum(eventTypes),
        packageId: z.string().max(40).nullish(),
        value: z.number().int().min(0).max(3_600_000).nullish(),
      }),
    )
    .min(1)
    .max(25),
});
/** A page load can send at most this many events (keeps a looping script from filling the table). */
const MAX_EVENTS_PER_SESSION = 400;

export async function recordEvents(slug: string, input: unknown) {
  const tour = await published(slug);
  const { session, events } = eventsInput.parse(input);
  const sent = await db.tourEvent.count({ where: { tourId: tour.id, session } });
  const room = Math.max(0, MAX_EVENTS_PER_SESSION - sent);
  const ids = new Set(tour.packages.map((p) => p.id));
  const rows = events.slice(0, room).map((e) => ({
    tourId: tour.id,
    session,
    type: e.type,
    packageId: e.packageId && ids.has(e.packageId) ? e.packageId : null,
    value: e.type === "time" ? (e.value ?? 0) : null,
  }));
  if (rows.length) await db.tourEvent.createMany({ data: rows });
  return { accepted: rows.length };
}

// --- leads ---------------------------------------------------------------------------------------

/** The form must stay open at least this long: bots post instantly. */
const MIN_FILL_MS = 2500;
const MAX_SNAPSHOT_BYTES = 2_000_000;

export const leadInput = z.object({
  name: z.string().trim().min(1).max(100),
  phone: z.string().trim().min(5).max(40),
  comment: z.string().trim().max(1000).optional(),
  packageId: z.string().max(40).nullish(),
  consent: z.literal(true),
  locale: z.enum(routing.locales),
  session: z
    .string()
    .regex(/^[a-z0-9]{12,32}$/)
    .optional(),
  /** Honeypot: hidden from people, filled by bots */
  website: z.string().max(200).optional(),
  elapsedMs: z.number().int().min(0),
  /** data:image/jpeg;base64,… of the 3D view */
  snapshot: z
    .string()
    .max(MAX_SNAPSHOT_BYTES * 1.4)
    .optional(),
});

export function hashIp(ip: string) {
  return createHash("sha256")
    .update(`${process.env.BETTER_AUTH_SECRET ?? "dev"}:lead:${ip}`)
    .digest("hex")
    .slice(0, 32);
}

/** Re-encodes the buyer's snapshot (never stores bytes from the browser as they are). */
async function cleanSnapshot(dataUrl: string | undefined) {
  const m = dataUrl?.match(/^data:image\/(jpeg|png);base64,([A-Za-z0-9+/=]+)$/);
  if (!m) return null;
  const raw = Buffer.from(m[2]!, "base64");
  if (raw.length > MAX_SNAPSHOT_BYTES) return null;
  try {
    return await sharp(raw, { limitInputPixels: 4096 * 4096, failOn: "error" })
      .resize({ width: 1280, height: 1280, fit: "inside", withoutEnlargement: true })
      .jpeg({ quality: 80 })
      .toBuffer();
  } catch {
    return null;
  }
}

export async function createLead(slug: string, input: unknown, ip: string, origin: string) {
  const tour = await published(slug);
  const data = leadInput.parse(input);
  if (data.website || data.elapsedMs < MIN_FILL_MS) throw new PublicTourError("spam");
  const phone = normalizePhone(data.phone, tour.organization.country);
  if (!phone) throw new PublicTourError("invalid_phone");

  const ipHash = hashIp(ip);
  const [recentFromIp, recentForTour] = await Promise.all([
    db.lead.count({ where: { ipHash, createdAt: { gte: new Date(Date.now() - 10 * 60_000) } } }),
    db.lead.count({ where: { tourId: tour.id, createdAt: { gte: new Date(Date.now() - 60 * 60_000) } } }),
  ]);
  if (recentFromIp >= 3 || recentForTour >= 60) throw new PublicTourError("too_many");

  const pkg = tour.packages.find((p) => p.id === data.packageId) ?? null;
  const variant = pkg
    ? {
        packageName: pkg.name,
        stage: pkg.stage,
        style: pkg.style,
        furniture: pkg.furniture,
        price: pkg.price === null ? null : Number(pkg.price),
        currency: tour.currency,
      }
    : {};
  const snapshot = await cleanSnapshot(data.snapshot);
  const lead = await db.lead.create({
    data: {
      organizationId: tour.organizationId,
      tourId: tour.id,
      unitId: tour.unitId,
      packageId: pkg?.id ?? null,
      name: data.name,
      phone,
      comment: data.comment || null,
      variant,
      locale: data.locale,
      consentVersion: CONSENT_VERSION,
      consentAt: new Date(),
      ipHash,
    },
    select: { id: true, createdAt: true },
  });
  if (snapshot) {
    const key = `leads/${tour.organizationId}/${lead.id}.jpg`;
    await getStorage().put(key, snapshot, "image/jpeg");
    await db.lead.update({ where: { id: lead.id }, data: { snapshotKey: key } });
  }
  if (data.session)
    await db.tourEvent.create({
      data: { tourId: tour.id, session: data.session, type: "lead", packageId: pkg?.id ?? null },
    });

  // Notify the team; a mail failure never loses the lead (it is already saved and visible in the cabinet).
  const to = tour.notifyEmail ?? (await ownerEmail(tour.organizationId));
  if (to) {
    const mailLocale = (routing.locales as readonly string[]).includes(tour.organization.defaultLocale ?? "")
      ? (tour.organization.defaultLocale as Locale)
      : (tour.locale as Locale);
    try {
      await sendMail(
        await buildLeadMail({
          to,
          locale: mailLocale,
          url: `${origin}/${mailLocale}/app/leads`,
          unit:
            tour.unit.project.kind === "single"
              ? tour.unit.project.name
              : `${tour.unit.project.name} · ${tour.unit.name}`,
          name: data.name,
          phone: formatPhone(phone, tour.organization.country),
          comment: data.comment ?? "",
          variant: pkg?.name ?? "",
        }),
      );
    } catch (error) {
      console.error("lead mail failed", lead.id, error);
    }
  }
  return { id: lead.id };
}

async function ownerEmail(organizationId: string) {
  const owner = await db.member.findFirst({
    where: { organizationId, role: "owner" },
    select: { user: { select: { email: true } } },
  });
  return owner?.user.email ?? null;
}

/** Client IP for rate limiting (first hop of X-Forwarded-For behind the platform's proxy). */
export function clientIp(request: Request) {
  return (
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    request.headers.get("x-real-ip") ||
    "unknown"
  );
}
