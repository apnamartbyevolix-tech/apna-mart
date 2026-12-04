import { useLanguage } from "@/contexts/LanguageContext";
import type { ReactNode } from "react";
import { Link } from "wouter";
import {
  ArrowRight,
  Clock3,
  MapPin,
  Plus,
  Star,
  Store,
  Minus,
  Package,
  Wheat,
  Milk,
  Droplet,
  Coffee,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { useMarket } from "@/components/MarketChrome";
import {
  imageFallback,
  formatINR,
  type MarketProduct,
  type MarketShop,
} from "@/lib/marketplace";

export function SectionHeading({
  eyebrow,
  title,
  href,
  action = "See all",
}: {
  eyebrow?: string;
  title: string;
  href?: string;
  action?: string;
}) {
  const { t } = useLanguage();
  return (
    <div className="section-heading">
      <div>
        {eyebrow && <p className="eyebrow">{t(eyebrow)}</p>}
        <h2>{t(title)}</h2>
      </div>
      {href && (
        <Link href={href} className="text-link">
          {t(action)}
          <ArrowRight className="size-4" />
        </Link>
      )}
    </div>
  );
}
export function ProductCard({
  product,
  shopName,
}: {
  product: MarketProduct;
  shopName?: string;
}) {
  const { t } = useLanguage();
  const { addToCart, cart, setQuantity } = useMarket();
  const quantity = cart.find(l => l.product.id === product.id)?.quantity || 0;
  const Artwork = /rice|atta|flour/i.test(product.name)
    ? Wheat
    : /milk|dairy/i.test(product.name)
      ? Milk
      : /oil|soap/i.test(product.name)
        ? Droplet
        : /tea|coffee/i.test(product.name)
          ? Coffee
          : Package;
  const available = product.inStock && product.availability === "available";
  return (
    <article className="product-card">
      <Link href={`/product/${product.id}`} className="product-image-wrap">
        {product.image && product.image !== "/product-placeholder.svg" ? (
          <img
            onError={imageFallback}
            loading="lazy"
            decoding="async"
            width={512}
            height={512}
            src={product.image}
            alt={product.name}
          />
        ) : (
          <span
            className="product-artwork"
            aria-label="Product photo unavailable"
          >
            <Artwork />
            <small>ILLUSTRATION</small>
          </span>
        )}
        {product.offer && (
          <span className="product-offer-badge">
            {formatINR(product.offer.referencePricePaise - product.pricePaise)}{" "}
            OFF
          </span>
        )}
        {product.isDemo && <span className="demo-sticker">Fictional demo</span>}
      </Link>
      <div className="product-card-body">
        <Link href={`/product/${product.id}`} className="product-title">
          {product.name}
        </Link>
        <p className="product-unit">
          {product.unit} · {available ? t("In stock") : t("Out of stock")}
        </p>
        <div className="product-buy">
          <div>
            <strong>{formatINR(product.pricePaise)}</strong>
            {product.offer ? (
              <del>{formatINR(product.offer.referencePricePaise)}</del>
            ) : product.mrpPaise && product.mrpPaise > product.pricePaise ? (
              <del>{formatINR(product.mrpPaise)}</del>
            ) : null}
          </div>
          {quantity ? (
            <div className="product-stepper">
              <button
                aria-label={"Decrease " + product.name + " quantity"}
                onClick={() => setQuantity(product.id, quantity - 1)}
              >
                <Minus size={14} />
              </button>
              <b aria-live="polite">{quantity}</b>
              <button
                aria-label={"Increase " + product.name + " quantity"}
                disabled={
                  !available || quantity>=100 || !!product.offer?.maxPerOrder &&
                  quantity >= product.offer.maxPerOrder
                }
                onClick={() => addToCart(product)}
              >
                <Plus size={14} />
              </button>
            </div>
          ) : (
            <button
              className="product-add-text"
              aria-label={"Add " + product.name + " to cart"}
              disabled={!available}
              onClick={() => addToCart(product)}
            >
              {t("ADD")}{" "}
            </button>
          )}
        </div>
        {product.gstIncluded && <small className="product-offer-limit">{t("GST included")}</small>}
        <Link href={`/shop/${product.shopId}`} className="product-shop">
          {shopName || product.shopName || "View shop"}
        </Link>
        {product.offer?.maxPerOrder && (
          <small className="product-offer-limit">
            Offer: max {product.offer.maxPerOrder} per order
          </small>
        )}
      </div>
    </article>
  );
}
export function ShopCard({ shop }: { shop: MarketShop }) {
  return (
    <Link href={`/shop/${shop.id}`} className="shop-card">
      <div className="shop-cover">
        <img onError={imageFallback} loading="lazy" src={shop.image} alt="" />
        {shop.isDemo && <span className="demo-sticker">Fictional demo</span>}
        <span className="open-pill">
          <span />
          {shop.isOpen ? "Open" : "Closed"}
        </span>
      </div>
      <div className="shop-card-copy">
        <div className="shop-title-row">
          <div>
            <h3>{shop.name}</h3>
            <p>{shop.categoryLabel}</p>
            {shop.ratingCount > 0 && (
              <small className="shop-rating">
                <Star className="size-3" fill="currentColor" />{" "}
                {shop.ratingAverage?.toFixed(1)} · {shop.ratingCount} reviews
              </small>
            )}
          </div>
          <span className="shop-arrow">
            <ArrowRight />
          </span>
        </div>
        <div className="shop-meta">
          <span>
            <Clock3 />
            {shop.eta}
          </span>
          <span>
            <MapPin />
            {shop.locality}
          </span>
        </div>
        <p className="shop-delivery">
          {shop.deliveryEnabled
            ? `Delivery ${formatINR(shop.deliveryFeePaise)}`
            : "Pickup only"}{" "}
          · minimum {formatINR(shop.minimumPaise)}
        </p>
      </div>
    </Link>
  );
}
export function EmptyState({
  icon: Icon = Store,
  heading: Heading = "h3",
  title,
  children,
}: {
  icon?: typeof Store;
  heading?: "h2" | "h3";
  title: string;
  children: ReactNode;
}) {
  const { t } = useLanguage();
  return (
    <div className="empty-state">
      <span className="empty-icon">
        <Icon />
      </span>
      <Heading>{t(title)}</Heading>
      <p>{children}</p>
    </div>
  );
}
export function IntegrationNote({
  title = "Not connected yet",
  children,
}: {
  title?: string;
  children: ReactNode;
}) {
  const { t } = useLanguage();
  return (
    <div className="integration-note">
      <span className="integration-mark">i</span>
      <div>
        <strong>{t(title)}</strong>
        <p>{children}</p>
      </div>
    </div>
  );
}
export function QueryState({
  loading,
  error,
  empty,
  children,
}: {
  loading: boolean;
  error?: unknown;
  empty?: boolean;
  children?: ReactNode;
}) {
  const { t } = useLanguage();
  if (loading)
    return (
      <div className="loading-card">
        <span className="loading-spinner" />
        {t("Loading…")}
      </div>
    );
  if (error)
    return (
      <div className="no-results">
        <Store />
        <h2>{t("We could not load this page")}</h2>
        <p>{t("Check your connection and try again. Your cart is saved on this device.")}</p>
        <Button onClick={() => window.location.reload()}>{t("Try again")}</Button>
      </div>
    );
  if (empty)
    return (
      <EmptyState title="Nothing listed here yet">
        {t("No matching products or shops are available here yet.")}
      </EmptyState>
    );
  return <>{children}</>;
}
