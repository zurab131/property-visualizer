import { createSign, generateKeyPairSync } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type * as Helpers from "./helpers";

const hasDb = Boolean(process.env.TEST_DATABASE_URL);

let db: typeof import("@/server/db").db;
let loadOrgContext: typeof import("@/server/org-context").loadOrgContext;
let billing: typeof import("@/server/billing/service");
let plans: typeof import("@/server/billing/plans");
let paddleMod: typeof import("@/server/billing/providers/paddle");
let tours: typeof import("@/server/tours/service");
let projectRepo: typeof import("@/server/projects").projectRepo;
let admin: typeof import("@/server/admin-service");
let h: typeof Helpers;

const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const PADDLE_SECRET = "pdl_ntfset_integration";
const saved = { ...process.env };

/** Network calls to providers, answered like the real APIs would. */
const calls: { url: string; body: unknown }[] = [];
const run = Math.random().toString(36).slice(2, 8);
let seq = 0;
let failNextCharge = false;
function fakeFetch(url: string | URL, init?: RequestInit) {
  const u = String(url);
  const body =
    init?.body && typeof init.body === "string" && init.body.startsWith("{")
      ? JSON.parse(init.body)
      : init?.body;
  calls.push({ url: u, body });
  const json = (data: unknown) => Promise.resolve(new Response(JSON.stringify(data), { status: 200 }));
  if (u.includes("oauth2.bog.ge")) return json({ access_token: "tok", expires_in: 3600 });
  if (u.endsWith("/ecommerce/orders"))
    return json({
      id: `bog_order_${run}_${++seq}`,
      _links: { redirect: { href: "https://payment.bog.ge/?order=x" } },
    });
  if (u.includes("/subscriptions") && init?.method === "PUT")
    return Promise.resolve(new Response("", { status: 202 }));
  if (u.endsWith("/subscribe") && failNextCharge) {
    failNextCharge = false;
    return Promise.resolve(new Response("{}", { status: 500 }));
  }
  if (u.endsWith("/subscribe")) return json({ id: `bog_charge_${run}_${++seq}` });
  if (u.endsWith("/transactions"))
    return json({
      data: {
        id: `txn_${run}_${++seq}`,
        status: "ready",
        checkout: { url: "https://pay.example.test/checkout?_ptxn=1" },
      },
    });
  if (u.includes("/subscriptions/")) return json({ data: { id: "sub" } });
  return Promise.resolve(new Response("{}", { status: 404 }));
}

beforeAll(async () => {
  if (!hasDb) return;
  Object.assign(process.env, {
    PADDLE_API_KEY: "test",
    PADDLE_WEBHOOK_SECRET: PADDLE_SECRET,
    BOG_CLIENT_ID: "id",
    BOG_CLIENT_SECRET: "secret",
    BOG_PUBLIC_KEY: publicKey.export({ type: "spki", format: "pem" }).toString(),
  });
  vi.stubGlobal("fetch", vi.fn(fakeFetch));
  ({ db } = await import("@/server/db"));
  ({ loadOrgContext } = await import("@/server/org-context"));
  ({ projectRepo } = await import("@/server/projects"));
  billing = await import("@/server/billing/service");
  plans = await import("@/server/billing/plans");
  paddleMod = await import("@/server/billing/providers/paddle");
  tours = await import("@/server/tours/service");
  admin = await import("@/server/admin-service");
  h = await import("./helpers");
});

afterAll(() => {
  vi.unstubAllGlobals();
  process.env = saved;
});

beforeEach(() => {
  calls.length = 0;
});

async function setup(currency = "GEL") {
  const user = await h.makeUser("Owner");
  const org = await h.makeOrg(user.id);
  if (currency !== "GEL")
    await db.organization.update({ where: { id: org.id }, data: { billingCurrency: currency } });
  const ctx = await loadOrgContext(user.id, org.id);
  return { user, org, ctx, repo: billing.billingRepo(ctx) };
}

const balance = async (id: string) =>
  (await db.organization.findUniqueOrThrow({ where: { id } })).creditBalance;

function paddleWebhook(event: Record<string, unknown>) {
  const raw = JSON.stringify(event);
  return { raw, headers: new Headers({ "paddle-signature": paddleMod.signPaddle(raw, PADDLE_SECRET) }) };
}

function bogWebhook(body: Record<string, unknown>) {
  const raw = JSON.stringify({ event: "order_payment", zoned_request_time: new Date().toISOString(), body });
  const sig = createSign("RSA-SHA256").update(raw).sign(privateKey, "base64");
  return { raw, headers: new Headers({ "callback-signature": sig }) };
}

describe.skipIf(!hasDb)("billing", () => {
  it("Paddle (outside Georgia, USD): a pack payment credits once; a repeated webhook changes nothing", async () => {
    const { org, repo } = await setup("USD");
    const pack = await db.creditPack.findUniqueOrThrow({ where: { key: "pack-150" } });
    const { url, paymentId } = await repo.checkout(
      { kind: "pack", packId: pack.id },
      { origin: "https://app.test", locale: "en" },
    );
    expect(url).toContain("pay.example.test");
    const txnCall = calls.find((c) => c.url.endsWith("/transactions"))!;
    expect(txnCall.url).toContain("sandbox-api.paddle.com");
    expect(txnCall.body).toMatchObject({
      currency_code: "USD",
      custom_data: { paymentId, organizationId: org.id },
      items: [{ quantity: 1, price: { unit_price: { amount: "3900", currency_code: "USD" } } }],
    });
    const payment = await db.payment.findUniqueOrThrow({ where: { id: paymentId } });
    expect(payment).toMatchObject({ provider: "paddle", status: "pending", credits: 150 });

    const before = await balance(org.id);
    const event = {
      event_id: `evt_${payment.id}`,
      event_type: "transaction.completed",
      data: {
        id: payment.externalId,
        status: "completed",
        subscription_id: null,
        custom_data: { paymentId },
        currency_code: "USD",
        details: { totals: { grand_total: "3900" } },
      },
    };
    const first = paddleWebhook(event);
    expect(await billing.handleWebhook("paddle", first.raw, first.headers)).toEqual({
      applied: 1,
      duplicates: 0,
    });
    expect(await balance(org.id)).toBe(before + 150);
    // Paddle retries the same delivery (and a re-signed copy later): no second credit.
    expect(await billing.handleWebhook("paddle", first.raw, first.headers)).toEqual({
      applied: 0,
      duplicates: 1,
    });
    const again = paddleWebhook(event);
    await billing.handleWebhook("paddle", again.raw, again.headers);
    expect(await balance(org.id)).toBe(before + 150);
    const paid = await db.payment.findUniqueOrThrow({ where: { id: paymentId } });
    expect(paid.status).toBe("paid");
    expect(Number(paid.amountUsd)).toBe(39);
    expect(await db.creditLedgerEntry.count({ where: { paymentId } })).toBe(1);

    // A forged or tampered delivery is refused before anything is read.
    await expect(
      billing.handleWebhook("paddle", first.raw.replace("3900", "9900"), first.headers),
    ).rejects.toThrow(billing.SignatureError);
    await expect(billing.handleWebhook("paddle", first.raw, new Headers())).rejects.toThrow(
      billing.SignatureError,
    );
  });

  it("Bank of Georgia (Georgia, GEL): the order callback credits once; a bad signature is refused", async () => {
    const { org, repo } = await setup("GEL");
    const pack = await db.creditPack.findUniqueOrThrow({ where: { key: "pack-50" } });
    const { paymentId } = await repo.checkout(
      { kind: "pack", packId: pack.id },
      { origin: "https://app.test", locale: "ka" },
    );
    const order = calls.find((c) => c.url.endsWith("/ecommerce/orders"))!;
    expect(order.body).toMatchObject({
      external_order_id: paymentId,
      purchase_units: { currency: "GEL", total_amount: 40 },
    });
    const payment = await db.payment.findUniqueOrThrow({ where: { id: paymentId } });
    expect(payment.provider).toBe("bog");

    const before = await balance(org.id);
    const cb = bogWebhook({
      order_id: payment.externalId,
      external_order_id: paymentId,
      order_status: { key: "completed" },
      purchase_units: { transfer_amount: "40.00", currency_code: "GEL" },
    });
    await billing.handleWebhook("bog", cb.raw, cb.headers);
    await billing.handleWebhook("bog", cb.raw, cb.headers);
    expect(await balance(org.id)).toBe(before + 50);
    const forged = bogWebhook({
      order_id: payment.externalId,
      external_order_id: paymentId,
      order_status: { key: "completed" },
    });
    await expect(
      billing.handleWebhook("bog", forged.raw, new Headers({ "callback-signature": "AAAA" })),
    ).rejects.toThrow(billing.SignatureError);

    // A rejected card: nothing credited, the payment shows as failed.
    const second = await repo.checkout(
      { kind: "pack", packId: pack.id },
      { origin: "https://app.test", locale: "ka" },
    );
    const p2 = await db.payment.findUniqueOrThrow({ where: { id: second.paymentId } });
    const rejected = bogWebhook({
      order_id: p2.externalId,
      external_order_id: p2.id,
      order_status: { key: "rejected" },
      reject_reason: "insufficient_funds",
    });
    await billing.handleWebhook("bog", rejected.raw, rejected.headers);
    expect((await db.payment.findUniqueOrThrow({ where: { id: p2.id } })).status).toBe("failed");
    expect(await balance(org.id)).toBe(before + 50);
  });

  it("concurrent duplicate deliveries still credit exactly once", async () => {
    const { org, repo } = await setup("USD");
    const pack = await db.creditPack.findUniqueOrThrow({ where: { key: "pack-50" } });
    const { paymentId } = await repo.checkout(
      { kind: "pack", packId: pack.id },
      { origin: "", locale: "en" },
    );
    const payment = await db.payment.findUniqueOrThrow({ where: { id: paymentId } });
    const before = await balance(org.id);
    const w = paddleWebhook({
      event_id: `evt_c_${paymentId}`,
      event_type: "transaction.completed",
      data: {
        id: payment.externalId,
        subscription_id: null,
        custom_data: { paymentId },
        currency_code: "USD",
      },
    });
    const results = await Promise.allSettled(
      Array.from({ length: 5 }, () => billing.handleWebhook("paddle", w.raw, w.headers)),
    );
    expect(results.every((r) => r.status === "fulfilled")).toBe(true);
    expect(await balance(org.id)).toBe(before + 50);
  });

  it("subscriptions: BoG plan with monthly credits, renewal by saved card, cancel → back to trial", async () => {
    const { org, repo, ctx } = await setup("GEL");
    expect((await plans.orgPlan(org.id)).key).toBe("trial");
    const { paymentId } = await repo.checkout(
      { kind: "plan", planKey: "start" },
      { origin: "", locale: "en" },
    );
    expect(calls.some((c) => c.url.endsWith("/subscriptions"))).toBe(true); // card saved for renewals
    const payment = await db.payment.findUniqueOrThrow({ where: { id: paymentId } });
    const before = await balance(org.id);
    const cb = bogWebhook({
      order_id: payment.externalId,
      external_order_id: paymentId,
      order_status: { key: "completed" },
    });
    await billing.handleWebhook("bog", cb.raw, cb.headers);
    expect(await balance(org.id)).toBe(before + 200);
    const plan = await plans.orgPlan(org.id);
    expect(plan).toMatchObject({ key: "start", watermark: false, embed: true, publishedTours: 5 });
    const sub = await db.subscription.findUniqueOrThrow({ where: { organizationId: org.id } });
    expect(sub).toMatchObject({ status: "active", externalId: payment.externalId });

    // A month later the worker charges the saved card; the bank's callback adds the month's credits.
    const later = new Date(sub.currentPeriodEnd!.getTime() + 3_600_000);
    expect(await billing.runRenewals(later, [org.id])).toMatchObject({ charged: 1 });
    expect(await billing.runRenewals(later, [org.id])).toMatchObject({ charged: 0 }); // not twice a day
    const renewal = await db.payment.findFirstOrThrow({ where: { organizationId: org.id, kind: "renewal" } });
    expect(calls.some((c) => c.url.endsWith(`/ecommerce/orders/${payment.externalId}/subscribe`))).toBe(true);
    const rc = bogWebhook({
      order_id: renewal.externalId,
      external_order_id: renewal.id,
      order_status: { key: "completed" },
    });
    await billing.handleWebhook("bog", rc.raw, rc.headers);
    expect(await balance(org.id)).toBe(before + 400);
    const renewed = await db.subscription.findUniqueOrThrow({ where: { organizationId: org.id } });
    expect(renewed.currentPeriodEnd!.getTime()).toBeGreaterThan(sub.currentPeriodEnd!.getTime());

    await repo.cancel();
    await billing.runRenewals(new Date(renewed.currentPeriodEnd!.getTime() + 1000), [org.id]);
    expect((await db.subscription.findUniqueOrThrow({ where: { organizationId: org.id } })).status).toBe(
      "canceled",
    );
    expect((await plans.orgPlan(org.id)).key).toBe("trial");
    void ctx;
  });

  it("a failed renewal becomes a reminder invoice; paying it online keeps the plan", async () => {
    const { org, repo } = await setup("GEL");
    const { paymentId } = await repo.checkout({ kind: "plan", planKey: "pro" }, { origin: "", locale: "en" });
    const payment = await db.payment.findUniqueOrThrow({ where: { id: paymentId } });
    const cb = bogWebhook({
      order_id: payment.externalId,
      external_order_id: paymentId,
      order_status: { key: "completed" },
    });
    await billing.handleWebhook("bog", cb.raw, cb.headers);
    const sub = await db.subscription.findUniqueOrThrow({ where: { organizationId: org.id } });
    const later = new Date(sub.currentPeriodEnd!.getTime() + 60_000);
    // The bank refuses the saved-card charge.
    failNextCharge = true;
    expect(await billing.runRenewals(later, [org.id])).toMatchObject({ invoiced: 1 });
    const invoice = await db.invoice.findFirstOrThrow({ where: { organizationId: org.id, status: "open" } });
    expect(invoice).toMatchObject({ planKey: "pro", credits: 600, currency: "GEL" });
    expect(Number(invoice.amount)).toBe(269);
    const owner = await db.member.findFirstOrThrow({
      where: { organizationId: org.id },
      include: { user: true },
    });
    const mail = await db.devMail.findFirstOrThrow({
      where: { to: owner.user.email },
      orderBy: { createdAt: "desc" },
    });
    expect(mail.subject).toContain(invoice.number);
    expect((await db.subscription.findUniqueOrThrow({ where: { organizationId: org.id } })).status).toBe(
      "past_due",
    );
    expect((await plans.orgPlan(org.id)).key).toBe("pro"); // grace period

    const before = await balance(org.id);
    const pay = await repo.checkout({ kind: "invoice", invoiceId: invoice.id }, { origin: "", locale: "en" });
    const p = await db.payment.findUniqueOrThrow({ where: { id: pay.paymentId } });
    const paid = bogWebhook({
      order_id: p.externalId,
      external_order_id: p.id,
      order_status: { key: "completed" },
    });
    await billing.handleWebhook("bog", paid.raw, paid.headers);
    expect(await balance(org.id)).toBe(before + 600);
    expect((await db.invoice.findUniqueOrThrow({ where: { id: invoice.id } })).status).toBe("paid");
    expect((await db.subscription.findUniqueOrThrow({ where: { organizationId: org.id } })).status).toBe(
      "active",
    );
  });

  it("contract: an admin's invoice confirmed by hand grants credits and the plan until the contract ends", async () => {
    const { org, user } = await setup("USD");
    const adminUser = await h.makeUser("Admin");
    const invoice = await billing.createInvoice(
      org.id,
      {
        description: "Annual contract",
        amount: 2400,
        currency: "USD",
        credits: 5000,
        planKey: "business",
        months: 12,
      },
      adminUser.id,
    );
    const before = await balance(org.id);
    await billing.confirmInvoice(invoice.id, adminUser.id);
    await billing.confirmInvoice(invoice.id, adminUser.id); // a double click does nothing
    expect(await balance(org.id)).toBe(before + 5000);
    const o = await db.organization.findUniqueOrThrow({ where: { id: org.id } });
    expect(o.plan).toBe("business");
    expect(o.contractUntil!.getTime()).toBeGreaterThan(Date.now() + 360 * 86_400_000);
    expect(
      await db.payment.count({ where: { organizationId: org.id, provider: "manual", status: "paid" } }),
    ).toBe(1);
    // When the contract ends, the workspace returns to the trial.
    await billing.runRenewals(new Date(o.contractUntil!.getTime() + 1000), [org.id]);
    expect((await db.organization.findUniqueOrThrow({ where: { id: org.id } })).plan).toBe("trial");
    void user;
  });

  it("plan limits: published tours and admin overrides; manual credits never below zero", async () => {
    const { org, ctx } = await setup();
    const repo = tours.tourRepo(ctx);
    const unitIds: string[] = [];
    for (const name of ["A", "B"]) {
      const p = await projectRepo(ctx).create({ name, kind: "single" });
      unitIds.push(p.units[0]!.id);
    }
    const [a, b] = await Promise.all(unitIds.map(async (u) => (await repo.create(u)).tour!));
    await repo.update(a!.id, { published: true });
    await expect(repo.update(b!.id, { published: true })).rejects.toMatchObject({ code: "tour_limit" });
    await repo.update(a!.id, { published: true }); // re-saving the published one is fine
    const adminUser = await h.makeUser("Admin");
    await admin.setOrganizationPlan(
      org.id,
      {
        plan: "trial",
        contractUntil: null,
        limits: { publishedTours: 2, seats: null, monthlyCredits: null },
      },
      adminUser.id,
    );
    await repo.update(b!.id, { published: true });
    expect((await plans.orgPlan(org.id)).publishedTours).toBe(2);

    const start = await balance(org.id);
    await admin.adjustCredits(org.id, { amount: 25, note: "contract bonus" }, adminUser.id);
    await expect(
      admin.adjustCredits(org.id, { amount: -(start + 1000), note: "too much" }, adminUser.id),
    ).rejects.toThrow();
    expect(await balance(org.id)).toBe(start + 25);
  });

  it("admin price changes: new operation price version; per-currency plan prices; report sums payments", async () => {
    const adminUser = await h.makeUser("Admin");
    const current = await admin.operationPrices();
    const base = current.find((r) => r.operation === "floorplan" && r.option === "base")!;
    const version = await admin.setOperationPrices("floorplan", { base: base.credits + 1 }, adminUser.id);
    expect(version).toBe(base.version + 1);
    expect((await admin.operationPrices()).find((r) => r.operation === "floorplan")?.credits).toBe(
      base.credits + 1,
    );
    await admin.setOperationPrices("floorplan", { base: base.credits }, adminUser.id);

    await admin.savePack(
      { key: "pack-test", credits: 10, active: false, position: 99, prices: { USD: 5, EUR: null } },
      adminUser.id,
    );
    const pack = await db.creditPack.findUniqueOrThrow({
      where: { key: "pack-test" },
      include: { prices: true },
    });
    expect(pack.prices.map((p) => p.currency)).toEqual(["USD"]);
    const rows = await admin.dailyReport(2);
    expect(rows).toHaveLength(2);
    expect(rows[0]!.day).toBe(new Date().toISOString().slice(0, 10)); // newest first
    expect(rows[0]!.revenueUsd).toBeGreaterThan(0); // the payments above happened today
  });
});
