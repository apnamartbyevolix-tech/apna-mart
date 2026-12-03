import { quoteMarketplaceTax } from "../../../shared/marketplace-tax";
import { startOrderWorker, MAX_ORDER_SYNC_ATTEMPTS, orderRetryDelay } from "../../marketplace/work-scheduler";
/** v1.2-sandbox implementation, confined to disposable localhost databases. */
import express, { type Express } from "express";
import {verifyConnection} from './link-auth';
import {withinShopHours} from '../../../shared/shop-hours';
import {
  randomUUID,
  createHash,
  createHmac,
  timingSafeEqual,
} from "node:crypto";
import { sql, eq } from "drizzle-orm";
import { z } from "zod";
import { TRPCError } from "@trpc/server";
import { getDb } from "../../db";
import {
  products,
  vendorProfiles,
  vendorCategories,
  orders,
  paymentRecords,
  orderItems,
  categories, users,
} from "../../../drizzle/schema";
import { ApnaTransportError, SignedSandboxTransport } from "./transport";
import type { Operation } from "./adapter";
import { isReviewDemo } from "../../auth/review-demo-context";
import { prepareCheckout } from "../../marketplace/checkout";
import { provisionPublishedLocation } from "../../marketplace/published-location";

export { sandboxEnabled, productionConnector, protocolRevision, assertSandbox } from "./config";
import { sandboxEnabled, productionConnector, protocolRevision, legacyRevision, catalogueV2, assertSandbox } from "./config";
import { publicCatalogueImage } from "./public-media";
const rows = async (db: any, q: any): Promise<any[]> => {
  const r = await db.execute(q);
  return r.rows as any[];
};
const canonical = (v: any): string =>
  Array.isArray(v)
    ? "[" + v.map(canonical).join(",") + "]"
    : v && typeof v === "object"
      ? "{" +
        Object.keys(v)
          .sort()
          .map(k => JSON.stringify(k) + ":" + canonical(v[k]))
          .join(",") +
        "}"
      : JSON.stringify(v);
const decode = (v: any) => (typeof v === "string" ? JSON.parse(v) : v);
function transport() {
  assertSandbox();
  return new SignedSandboxTransport({
    baseUrl: process.env.APNA_SANDBOX_URL!,
    allowedSandboxHosts: productionConnector() ? ["api.apnagalla.in"] : ["localhost"],
    apiKey: process.env.APNA_SANDBOX_KEY!,
    signingSecret: process.env.APNA_SANDBOX_SECRET!,
    encodeSignature: d => d.toString("hex"),
  });
}
const wire = (op: Operation, b: any, key: string) =>
  transport().post(op, { ...b, revision: b.revision || legacyRevision() }, key,
    { maxAttempts: 1, timeoutMs: op === "verifyMerchant" ? 2500 : 4000 });
const unavailable = () =>
  new TRPCError({
    code: "PRECONDITION_FAILED",
    message:
      "The shop connection could not be confirmed. Your existing orders are safe. Try again shortly.",
  });
/** Reservation rejection is a failed cart confirmation, never permission to create an order. */
export async function confirmCheckoutReservation(send: () => Promise<unknown>) {
  try { return await send(); }
  catch (error) {
    if (!(error instanceof ApnaTransportError)) throw error;
    if (error.code === 'REJECTED' && (error.status === 400 || error.status === 409))
      throw new TRPCError({code:'CONFLICT',message:'The shop stock or price changed. Review your cart and total before confirming again.'});
    if (error.code === 'REJECTED') throw unavailable();
    throw new TRPCError({code:'SERVICE_UNAVAILABLE',message:'The shop could not confirm this cart yet. Keep your cart and try again shortly.'});
  }
}
async function verify(merchantId: string) {
  const v: any = await wire("verifyMerchant", { merchantId, revision: protocolRevision() }, randomUUID());
  if (
    v?.isValid !== true ||
    v.currency !== "INR" ||
    v.marketplaceEnabled !== true ||
    v.live !== true ||
    typeof v.tier !== "string" ||
    !v.tier ||
    !Number.isFinite(Date.parse(v.expiresAt)) ||
    Date.parse(v.expiresAt) <= Date.now()
  )
    throw unavailable();
  return v;
}

export const catalogueSchema = z
  .object({
    revision: z.enum(["1.2-sandbox", "1.2", "2.0-sandbox", "2.0"]),
    merchantId: z.string().uuid(),
    version: z.number().int().positive(),
    live: z.boolean(),
    shop: z.object({ initialFulfillment:z.object({deliveryEnabled:z.boolean(),pickupEnabled:z.boolean()}).strict().refine(value=>value.deliveryEnabled||value.pickupEnabled,'Keep delivery or pickup enabled').optional(), imageUrl:z.string().max(350).nullable().optional(), name: z.string().trim().min(2).max(100), city:z.string().trim().min(2).max(100).optional(), state:z.string().trim().min(2).max(100).optional(), address:z.string().trim().min(3).max(1000).optional(), postalCode:z.string().regex(/^\d{6}$/).optional(), phone:z.string().max(50).optional() }).strict(),
    eligibility: z
      .object({
        isValid: z.boolean(),
        tier: z.string(),
        expiresAt: z.string().datetime(),
        marketplaceEnabled: z.boolean(),
        currency: z.literal("INR"),
      })
      .strict(),
    items: z
      .array(
        z
          .object({
            tax: z.object({ schema: z.literal(1), netUnitPaise: z.number().int().positive().max(100000000), offerNetUnitPaise: z.number().int().positive().max(100000000).nullable(), gstBps: z.number().int().min(0).max(10000), hsn: z.string().max(30).nullable() }).strict().optional(),
            imageUrl:z.string().max(350).nullable().optional(),
            sku: z.string().min(1).max(100),
            name: z.string().min(1).max(180),
            unit: z.string().min(1).max(48),
            pricePaise: z.number().int().positive().max(100000000),
            quantity: z.number().int().min(0).max(1000000),
            offer:z.object({id:z.string().uuid(),title:z.string().min(3).max(100),festival:z.string().max(40).nullable(),referencePricePaise:z.number().int().positive(),pricePaise:z.number().int().positive(),startsAt:z.string().datetime(),endsAt:z.string().datetime(),maxPerOrder:z.number().int().positive().max(100).nullable()}).nullable().optional(),
          })
          .strict()
      )
      .max(500),
  })
  .strict().superRefine((value, ctx) => {
    const v2 = value.revision.startsWith("2.0");
    if (!v2 && value.items.length > 30) ctx.addIssue({ code: "custom", message: "Legacy catalogue is limited to 30 products" });
    for (const item of value.items) {
      if (!v2 && item.tax || v2 && !item.tax) { ctx.addIssue({ code: "custom", message: "Tax snapshot does not match protocol revision" }); continue; }
      if (!item.tax) continue;
      try {
        const net = item.offer ? item.tax.offerNetUnitPaise : item.tax.netUnitPaise;
        if (!net || quoteMarketplaceTax(net, item.tax.gstBps, 1).totalPaise !== item.pricePaise ||
          (item.offer && (quoteMarketplaceTax(item.tax.netUnitPaise, item.tax.gstBps, 1).totalPaise !== item.offer.referencePricePaise || item.offer.pricePaise !== item.pricePaise)) ||
          (!item.offer && item.tax.offerNetUnitPaise !== null)) throw Error();
      } catch { ctx.addIssue({ code: "custom", message: "Tax-inclusive prices do not match the signed snapshot" }); }
    }
  });
/** One atomic catalogue replacement with bounded SQL round trips, retaining published IDs. */
export async function writeCatalogueProducts(tx: any, vendorId: number, merchantId: string, items: z.infer<typeof catalogueSchema>["items"], production: boolean) {
  await tx.update(products).set({ availability: "archived" }).where(eq(products.vendorId, vendorId));
  if (!items.length) return;
  const prior = await rows(tx, sql`SELECT m.sku,m.product_id,p.slug,p."imageUrl",p."categoryId" FROM apna_products m JOIN products p ON p.id=m.product_id WHERE m.vendor_id=${vendorId} AND m.sku IN (${sql.join(items.map(item => sql`${item.sku}`), sql`,`)})`);
  const [shop] = await tx.select({ categoryId: vendorProfiles.categoryId }).from(vendorProfiles).where(eq(vendorProfiles.id, vendorId));
  if (!shop) throw Error("Publication shop unavailable");
  const values = items.map(item => {
    const old = prior.find(row => row.sku === item.sku);
    return { vendorId, categoryId: old?.categoryId || shop.categoryId,
      slug: old?.slug || "apna-" + createHash("sha256").update(item.sku).digest("hex").slice(0,24),
      name: item.name, unit: item.unit, pricePaise: item.pricePaise, stockQuantity: item.quantity,
      offerMeta: item.offer || null, taxMeta: item.tax || null,
      imageUrl: item.imageUrl === undefined ? (old?.imageUrl || null) : publicCatalogueImage(item.imageUrl, merchantId),
      availability: "available", isDemo: !production };
  });
  const stored = await tx.insert(products).values(values).onConflictDoUpdate({ target: [products.vendorId, products.slug], set: {
    name: sql`excluded.name`, unit: sql`excluded.unit`, pricePaise: sql`excluded."pricePaise"`, stockQuantity: sql`excluded."stockQuantity"`,
    offerMeta: sql`excluded."offerMeta"`, taxMeta: sql`excluded."taxMeta"`, imageUrl: sql`excluded."imageUrl"`, availability: "available", isDemo: !production,
  } }).returning({ id: products.id, slug: products.slug });
  const mappings = items.flatMap((item, index) => prior.some(row => row.sku === item.sku) ? [] : [sql`(${stored.find((row: any) => row.slug === values[index].slug)!.id},${vendorId},${item.sku})`]);
  if (mappings.length) await tx.execute(sql`INSERT INTO apna_products(product_id,vendor_id,sku) VALUES ${sql.join(mappings, sql`,`)}`);
}
type EligibilityScope = { townId?: number; zoneId?: number; vendorId?: number };
const eligibilityChecks = new Map<string, { until: number; pending?: Promise<void> }>();
export async function refreshLinkedEligibility(scope: EligibilityScope = {}) {
  if (!sandboxEnabled()) return;
  assertSandbox();
  const db = await getDb();
  if (!db) throw unavailable();
  const links = await rows(db, sql`SELECT l.* FROM apna_links l
    JOIN vendor_profiles v ON v.id=l.vendor_id
    WHERE ${scope.townId ? sql`v."townId"=${scope.townId}` : sql`true`}
      AND ${scope.zoneId ? sql`v."zoneId"=${scope.zoneId}` : sql`true`}
      AND ${scope.vendorId ? sql`l.vendor_id=${scope.vendorId}` : sql`true`}`);
  // Bound discovery latency and peer concurrency. Any rows not freshly verified
  // are excluded by the SQL publication condition, including after an outage.
  const deadline = Date.now() + 4500;
  let cursor = 0;
  async function worker() {
    while (cursor < links.length && Date.now() < deadline) {
      const l = links[cursor++];
      const cacheKey = l.merchant_id + ":" + l.version;
      const cached = eligibilityChecks.get(cacheKey);
      if (cached?.pending) { await cached.pending; continue; }
      if (cached && cached.until > Date.now()) continue;
      const check = { until: 0, pending: undefined as Promise<void> | undefined };
      check.pending = (async () => {
        let verified: any;
        try { if (l.live) verified = await verify(l.merchant_id); } catch {}
        const valid = !!verified && !!l.live;
        await db!.transaction(async tx => {
          // Recheck the catalogue version under its lock: a completed check of
          // an older live version must never undo a newer owner pause.
          const current = (await rows(tx, sql`SELECT version,live FROM apna_links
            WHERE merchant_id=${l.merchant_id} FOR UPDATE`))[0];
          if (!current || current.version !== l.version || current.live !== l.live) return;
          const [shop] = await tx.select({ settings: vendorProfiles.settings })
            .from(vendorProfiles).where(eq(vendorProfiles.id, l.vendor_id));
          await tx.execute(sql`UPDATE apna_links SET
            verified_at=${valid ? new Date() : new Date(0)},
            expires_at=${verified ? new Date(verified.expiresAt) : new Date(l.expires_at)}
            WHERE merchant_id=${l.merchant_id}`);
          await tx.update(vendorProfiles).set({ status: valid ? "approved" : "suspended",
            isOpen: valid && withinShopHours(shop?.settings) }).where(eq(vendorProfiles.id, l.vendor_id));
        });
        check.until = Date.now() + 5000;
      })();
      eligibilityChecks.set(cacheKey, check);
      try { await check.pending; }
      finally { check.pending = undefined; }
    }
  }
  await Promise.all(Array.from({ length: Math.min(4, links.length) }, worker));
  if (eligibilityChecks.size > 10000) {
    for (const [key, value] of eligibilityChecks) if (!value.pending && value.until < Date.now()) eligibilityChecks.delete(key);
  }
}
export function registerApnaSandbox(app: Express) {
  if (!sandboxEnabled()) return;
  assertSandbox();
  app.post(
    "/api/internal/apna/catalogue",
    express.raw({ type: "application/json", limit: catalogueV2() ? "512kb" : "64kb" }),
    async (req, res) => {
      try {
        const raw = req.body as Buffer,
          ts = String(req.headers["x-apna-galla-timestamp"] || ""),
          signature = String(req.headers["x-apna-galla-signature"] || ""),
          key = String(req.headers["x-apna-galla-key"] || ""),
          requestKey = String(req.headers["idempotency-key"] || "");
        const equal = (a: string, b: string) =>
          a.length === b.length &&
          timingSafeEqual(Buffer.from(a), Buffer.from(b));
        if (
          !Buffer.isBuffer(raw) ||
          raw.length > (catalogueV2() ? 524288 : 65536) ||
          !/^\d{10}$/.test(ts) ||
          Math.abs(Date.now() / 1000 - Number(ts)) > 120 ||
          !equal(key, process.env.APNA_SANDBOX_KEY!) ||
          !/^[0-9a-f]{64}$/.test(signature) ||
          !equal(
            signature,
            createHmac("sha256", process.env.APNA_SANDBOX_SECRET!)
              .update(ts + ".")
              .update(raw)
              .digest("hex")
          ) ||
          !z.string().uuid().safeParse(requestKey).success
        ) {
          res.status(401).json({ error: "Invalid sandbox authentication" });
          return;
        }
        try{verifyConnection('apna',req.method,req.originalUrl,raw,req.headers);}catch{res.status(401).json({message:'Invalid server signature'});return;}
        const b = catalogueSchema.parse(JSON.parse(raw.toString("utf8")));
        if(b.revision!==protocolRevision() && b.revision!==legacyRevision()) throw Error("Connector revision does not match this deployment");
        if(productionConnector() && b.live && (!b.shop.city||!b.shop.state||!b.shop.address)) throw Error("A real public shop address is required");
        if (new Set(b.items.map(i => i.sku)).size !== b.items.length)
          throw Error("Duplicate SKU");
        const db = await getDb();
        if (!db) throw Error("Database unavailable");
        const acknowledged = (await rows(db,sql`SELECT version FROM apna_links WHERE merchant_id=${b.merchantId}`))[0];
        // A delayed live event must be acknowledged after a newer pause, without reopening the shop.
        if(acknowledged && acknowledged.version >= b.version){res.json({success:true});return;}
        if (b.live) await verify(b.merchantId);
        await db.transaction(async tx => {
          // Named lock is unnecessary: the merchant row, or unique merchant slug for first publication, serializes delivery.
          const existing = (
            await rows(
              tx,
              sql`SELECT * FROM apna_links WHERE merchant_id=${b.merchantId} FOR UPDATE`
            )
          )[0];
          if (existing && existing.version >= b.version) return;
          let townId = Number(process.env.APNA_SANDBOX_TOWN_ID),
            zoneId = Number(process.env.APNA_SANDBOX_ZONE_ID),
            categoryId = Number(process.env.APNA_SANDBOX_CATEGORY_ID),
            userId = Number(process.env.APNA_SANDBOX_VENDOR_USER_ID);
          if(productionConnector()) {
            if(!b.live && !existing) return;
            if(!b.live) {
              await tx.update(vendorProfiles).set({status:"suspended",isOpen:false}).where(eq(vendorProfiles.id,existing.vendor_id));
              await tx.execute(sql`UPDATE apna_links SET live=false,version=${b.version},verified_at=now() WHERE merchant_id=${b.merchantId}`);
              return;
            }
            ({townId,zoneId}=await provisionPublishedLocation(tx,{city:b.shop.city!,state:b.shop.state!,postalCode:b.shop.postalCode}));
            await tx.insert(categories).values({slug:"local-shops",name:"Local shops"}).onConflictDoNothing();
            const [category]=await tx.select().from(categories).where(eq(categories.slug,"local-shops")); categoryId=category.id;
            const openId="apna-shop-"+b.merchantId;
            await tx.insert(users).values({openId,name:b.shop.name,loginMethod:"erp-managed",role:"user"}).onConflictDoNothing();
            const [owner]=await tx.select().from(users).where(eq(users.openId,openId)); userId=owner.id;
          }
          if (
            ![townId, zoneId, categoryId, userId].every(
              x => Number.isSafeInteger(x) && x > 0
            )
          )
            throw Error("Sandbox identity mapping required");
          let vendorId = existing?.vendor_id;
          if (!vendorId) {
            const v = await tx
              .insert(vendorProfiles)
              .values({
                userId,
                townId,
                zoneId,
                categoryId,
                slug: "apna-" + b.merchantId,
                shopName: b.shop.name,
              ...(b.shop.imageUrl!==undefined?{coverUrl:publicCatalogueImage(b.shop.imageUrl,b.merchantId),logoUrl:publicCatalogueImage(b.shop.imageUrl,b.merchantId)}:{}),
                address: productionConnector() ? b.shop.address! : "Demo Bazaar · sandbox test location",
                phone:productionConnector() ? b.shop.phone : undefined,
                isDemo: !productionConnector(),
                status: "pending",
                isOpen: false,
                deliveryEnabled: b.shop.initialFulfillment?.deliveryEnabled ?? true,
                pickupEnabled: b.shop.initialFulfillment?.pickupEnabled ?? true,
              }).returning({ insertId: vendorProfiles.id });
            vendorId = Number(v[0].insertId);
            await tx.insert(vendorCategories).values({ vendorId, categoryId });
          }
          const [hours]=await tx.select({settings:vendorProfiles.settings}).from(vendorProfiles).where(eq(vendorProfiles.id,vendorId));
          await tx
            .update(vendorProfiles)
            .set({
              shopName: b.shop.name,
              ...(b.shop.imageUrl!==undefined?{coverUrl:publicCatalogueImage(b.shop.imageUrl,b.merchantId),logoUrl:publicCatalogueImage(b.shop.imageUrl,b.merchantId)}:{}),
              ...(productionConnector()?{address:b.shop.address!,phone:b.shop.phone,townId,zoneId}:{}),
              status: b.live ? "approved" : "suspended",
              isOpen: b.live&&withinShopHours(hours?.settings),
            })
            .where(eq(vendorProfiles.id, vendorId));
          await writeCatalogueProducts(tx, vendorId, b.merchantId, b.items, productionConnector());
          await tx.execute(
            sql`INSERT INTO apna_links(merchant_id,vendor_id,version,live,expires_at,verified_at) VALUES(${b.merchantId},${vendorId},${b.version},${b.live},${new Date(b.eligibility.expiresAt)},now()) ON CONFLICT (merchant_id) DO UPDATE SET version=EXCLUDED.version,live=EXCLUDED.live,expires_at=EXCLUDED.expires_at,verified_at=now()`
          );
        });
        for (const key of eligibilityChecks.keys()) if (key.startsWith(b.merchantId + ":")) eligibilityChecks.delete(key);
        res.json({ success: true });
      } catch (error) {
        console.warn(JSON.stringify({event:'catalogue_update_unconfirmed',category:error instanceof z.ZodError?'VALIDATION':error instanceof Error?error.name:'UNKNOWN',...(error instanceof z.ZodError?{fields:error.issues.map(issue=>issue.path.join('.')).slice(0,10)}:{})}));
        res
          .status(503)
          .json({
            error: "Catalogue update was not confirmed; retry the same version",
          });
      }
    }
  );
  return startOrderWorker(async () => {
    const count = await relayApnaOutbox();
    const db = await getDb();
    const due = db ? await rows(db, sql`SELECT min(next_at) AS at FROM apna_outbox WHERE NOT done AND attempts<${MAX_ORDER_SYNC_ATTEMPTS} AND next_at>now()`) : [];
    return { count, nextAt: due[0]?.at ? new Date(due[0].at).getTime() : undefined };
  });
}

export type CheckoutHold = {
  reference: string;
  merchantId: string;
  reservationId: string;
  revision?: string;
};
export async function trustedCheckoutStock(
  db: any,
  input: any,
  userId: number
): Promise<ReadonlyMap<number, number>> {
  const map = new Map<number, number>();
  if (!sandboxEnabled() || !input.idempotencyKey) return map;
  const ref = createHash("sha256")
    .update(userId + ":" + input.idempotencyKey)
    .digest("hex");
  const c = (
    await rows(db, sql`SELECT * FROM apna_checkouts WHERE reference=${ref}`)
  )[0];
  const response = c && decode(c.response);
  if (
    !c ||
    c.vendor_id !== input.shopId ||
    c.state !== "HOLD" ||
    !response ||
    Date.parse(response.expiresAt) <= Date.now() ||
    !Number.isFinite(Date.parse(response.expiresAt))
  )
    return map;
  const mappings = await rows(
    db,
    sql`SELECT * FROM apna_products WHERE vendor_id=${input.shopId}`
  );
  for (const line of decode(c.body).items) {
    const m = mappings.find(m => m.sku === line.sku);
    if (m) map.set(m.product_id, line.quantity);
  }
  return map;
}
export async function orderSyncStatus(db: any, id: number) {
  if (!sandboxEnabled()) return null;
  const c = (
    await rows(db, sql`SELECT state FROM apna_checkouts WHERE order_id=${id}`)
  )[0];
  if (!c) return null;
  const errors = await rows(
    db,
    sql`SELECT last_error FROM apna_outbox WHERE order_id=${id} AND NOT done ORDER BY id DESC LIMIT 1`
  );
  return {
    state: c.state,
    pending: errors.length > 0,
    message: errors[0]?.last_error || null,
  };
}
export async function reserveForCheckout(
  db: any,
  input: any,
  user: any
): Promise<CheckoutHold | undefined> {
  if (!sandboxEnabled()) return;
  const l = (
    await rows(
      db,
      sql`SELECT * FROM apna_links WHERE vendor_id=${input.shopId}`
    )
  )[0];
  if (!l) {
    if (productionConnector()) throw unavailable();
    return;
  }
  if (!l.live) throw unavailable();
  await verify(l.merchant_id);
  const trusted = await trustedCheckoutStock(db, input, user.id);
  const prepared = await db.transaction((tx: any) =>
    prepareCheckout(tx, input, user, trusted)
  );
  if (input.quoteFingerprint !== prepared.quote.quoteFingerprint)
    throw new TRPCError({
      code: "CONFLICT",
      message: "Review the current cart and total before confirming",
    });
  if (
    prepared.totals.totalPaise !== prepared.totals.subtotalPaise ||
    prepared.totals.commissionPaise !== 0
  )
    throw unavailable();
  const mappings = await rows(
    db,
    sql`SELECT * FROM apna_products WHERE vendor_id=${input.shopId}`
  );
  const reference = createHash("sha256")
    .update(user.id + ":" + input.idempotencyKey)
    .digest("hex");
  const items = prepared.items
    .map((i: any) => {
      const m = mappings.find(m => m.product_id === i.product.id);
      if (!m) throw unavailable();
      return {
        sku: m.sku,
        quantity: i.quantity,
        pricePaise: i.product.pricePaise,
        ...(i.product.taxMeta ? { tax: i.product.taxMeta } : {}),
      };
    })
    .sort((a: any, b: any) => a.sku.localeCompare(b.sku));
  const body = { merchantId: l.merchant_id, reference, items, revision: protocolRevision() };
  const candidate = randomUUID();
  await db.execute(
    sql`INSERT INTO apna_checkouts(reference,merchant_id,vendor_id,request_key,body) VALUES(${reference},${l.merchant_id},${input.shopId},${candidate},${JSON.stringify(body)}) ON CONFLICT DO NOTHING`
  );
  const row = (
    await rows(
      db,
      sql`SELECT * FROM apna_checkouts WHERE reference=${reference}`
    )
  )[0];
  if (canonical(decode(row.body)) !== canonical(body))
    throw new TRPCError({
      code: "CONFLICT",
      message: "This checkout key belongs to another cart",
    });
  const result: any =
    decode(row.response) || (await confirmCheckoutReservation(() => wire("reserveStock", body, row.request_key)));
  if (
    result?.success !== true ||
    !z.string().uuid().safeParse(result.reservationId).success ||
    result.totalPaise !== prepared.totals.subtotalPaise ||
    !Number.isFinite(Date.parse(result.expiresAt)) ||
    Date.parse(result.expiresAt) <= Date.now()
  )
    throw unavailable();
  await db.execute(
    sql`UPDATE apna_checkouts SET response=${JSON.stringify(result)} WHERE reference=${reference}`
  );
  return {
    reference,
    merchantId: l.merchant_id,
    reservationId: result.reservationId,
    revision: decode(row.body).revision || legacyRevision(),
  };
}
export async function attachCheckout(
  tx: any,
  hold: CheckoutHold | undefined,
  orderId: number,
  orderNumber: string
) {
  if (!hold) return;
  await tx.execute(
    sql`UPDATE apna_checkouts SET order_id=${orderId} WHERE reference=${hold.reference} AND order_id IS NULL`
  );
  const body = {
    revision: hold.revision || legacyRevision(),
    merchantId: hold.merchantId,
    reservationId: hold.reservationId,
    orderNumber,
  };
  await tx.execute(
    sql`INSERT INTO apna_outbox(order_id,operation,request_key,body) VALUES(${orderId},'commit',${randomUUID()},${JSON.stringify(body)})`
  );
}
export async function relayApnaOutbox() {
  if (!sandboxEnabled()) return 0;
  assertSandbox();
  const db = await getDb();
  if (!db) return 0;
  const pending = await rows(
    db,
    sql`SELECT id FROM apna_outbox WHERE NOT done AND attempts<${MAX_ORDER_SYNC_ATTEMPTS} AND next_at<=now() AND (lease_until IS NULL OR lease_until<now()) AND (operation<>'sale' OR EXISTS(SELECT 1 FROM apna_checkouts c WHERE c.order_id=apna_outbox.order_id AND c.state<>'HOLD')) ORDER BY id LIMIT 8`
  );
  for (const candidate of pending) {
    const row = await db.transaction(async tx => {
      const r = (
        await rows(
          tx,
          sql`SELECT * FROM apna_outbox WHERE id=${candidate.id} AND NOT done AND attempts<${MAX_ORDER_SYNC_ATTEMPTS} AND (lease_until IS NULL OR lease_until<now()) FOR UPDATE`
        )
      )[0];
      if (!r) return;
      const checkout = (
        await rows(
          tx,
          sql`SELECT * FROM apna_checkouts WHERE order_id=${r.order_id}`
        )
      )[0];
      if (r.operation === "sale" && checkout.state === "HOLD") return;
      const [o] = await tx
        .select()
        .from(orders)
        .where(eq(orders.id, r.order_id));
      if (
        r.operation === "commit" &&
        ["cancelled", "rejected"].includes(o.status)
      ) {
        await tx.execute(
          sql`UPDATE apna_outbox SET done=true,last_error=NULL WHERE id=${r.id}`
        );
        return;
      }
      const response = decode(checkout.response);
      let operation = r.operation;
      let body = decode(r.body) || {
        revision: decode(checkout.body)?.revision || legacyRevision(),
        merchantId: checkout.merchant_id,
        reservationId: response.reservationId,
        orderNumber: o.orderNumber,
      };
      if (operation === "sale" && !r.body) {
        const [p] = await tx
          .select()
          .from(paymentRecords)
          .where(eq(paymentRecords.orderId, o.id));
        if (p?.collectedAmountPaise !== o.totalPaise) {
          await tx.execute(
            sql`UPDATE apna_outbox SET last_error='Cash collection needs reconciliation',attempts=${MAX_ORDER_SYNC_ATTEMPTS} WHERE id=${r.id}`
          );
          return;
        }
        body = {
          ...body,
          totalPaise: o.totalPaise,
          cashCollectedPaise: p.collectedAmountPaise,
        };
      }
      if (operation === "return") {
        const lines = await tx
          .select()
          .from(orderItems)
          .where(eq(orderItems.orderId, o.id));
        const mappings = await rows(
          tx,
          sql`SELECT * FROM apna_products WHERE vendor_id=${o.vendorId}`
        );
        if (!r.body)
          body = {
            ...body,
            disposition: lines.map(l => ({
              sku: mappings.find(m => m.product_id === l.productId)?.sku,
              restocked: l.restockedQuantity,
              damaged: l.damagedQuantity,
              missing: l.missingQuantity,
            })),
          };
        operation = "release";
      }
      const key = r.request_key || randomUUID();
      await tx.execute(
        sql`UPDATE apna_outbox SET request_key=${key},body=${JSON.stringify(body)},lease_until=(now() + INTERVAL '90 SECOND') WHERE id=${r.id}`
      );
      return { ...r, key, body, operation };
    });
    if (!row) continue;
    try {
      const op: Operation =
        row.operation === "commit"
          ? "commitStock"
          : row.operation === "sale"
            ? "postSale"
            : "releaseStock";
      const result: any = await wire(op, row.body, row.key);
      if (result?.success !== true) throw unavailable();
      await db.transaction(async tx => {
        await tx.execute(
          sql`UPDATE apna_outbox SET done=true,lease_until=NULL,last_error=NULL WHERE id=${row.id}`
        );
        if (row.operation === "commit")
          await tx.execute(
            sql`UPDATE apna_checkouts SET state='COMMITTED' WHERE order_id=${row.order_id} AND state='HOLD' AND EXISTS(SELECT 1 FROM orders WHERE id=${row.order_id} AND status NOT IN('cancelled','rejected'))`
          );
        else
          await tx.execute(
            sql`UPDATE apna_checkouts SET state=${row.operation === "sale" ? "FULFILLED" : "RELEASED"} WHERE order_id=${row.order_id}`
          );
      });
    } catch {
      await db.execute(
        sql`UPDATE apna_outbox SET attempts=attempts+1,last_error='Apna confirmation pending; retry is safe',next_at=now()+(${orderRetryDelay(Number(row.attempts))} * interval '1 millisecond'),lease_until=NULL WHERE id=${row.id}`
      );
    }
  }
  return pending.length;
}
