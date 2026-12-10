import { ImageResponse } from "next/og";
import { DEFAULT_BRANDING, resolveAccentSet } from "@/lib/branding";
import { brand } from "@/lib/brand";
import { ALLOK_BLUE, ALLOK_MARK, faviconInitial, REI_MARK_ACCENT } from "@/lib/favicon";
import { fallbackBranding, getBranding } from "@/server/branding";
import { headers } from "next/headers";
import { isAllokBrand, isAllokSaaSMode, isLegacyAppHost } from "@/lib/tenant-host";
import { resolveLegacyOrganizationId, resolveOrganizationIdForHost } from "@/server/auth/on-signup";

export const alt = "CRM de WhatsApp";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default async function Image() {
  const requestHeaders = await headers();
  const host = requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host");
  const organizationId = isAllokSaaSMode()
    ? await resolveOrganizationIdForHost(host) ?? (isLegacyAppHost(host) ? await resolveLegacyOrganizationId() : null)
    : undefined;
  const branding = await (isAllokSaaSMode() && !organizationId
    ? Promise.resolve({ ...DEFAULT_BRANDING, name: brand().name })
    : getBranding(organizationId)).catch(() => fallbackBranding());
  const { accent, fg } = resolveAccentSet(branding.accent);
  // Con marca (allok o Rei) firma su símbolo, como el favicon; en Vocero, la inicial.
  const saas = isAllokBrand();
  const rei = saas && brand().id === "rei";

  return new ImageResponse(
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        background: rei ? "#08110e" : saas ? "#0b0d0e" : "#08090a",
        color: rei ? "#f2f6f4" : saas ? "#f7f8f8" : "#f5f5f4",
        padding: "68px 80px",
        fontFamily: "sans-serif",
      }}
    >
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
        {rei ? (
          // Satori no dibuja <text> dentro de un SVG (la imagen daba 502): la R va en un div.
          <div
            style={{
              display: "flex",
              width: 52,
              height: 52,
              borderRadius: 11,
              background: REI_MARK_ACCENT,
              color: "#ffffff",
              alignItems: "center",
              justifyContent: "center",
              fontFamily: "serif",
              fontSize: 25,
              fontWeight: 600,
            }}
          >
            R
          </div>
        ) : saas ? (
          <svg width={52} height={52} viewBox="0 0 64 64">
            <rect width="64" height="64" rx="15" fill="#0b0d0e" stroke="#f7f8f8" strokeOpacity="0.15" />
            <path d={ALLOK_MARK.ring} fill="none" stroke="#f7f8f8" strokeWidth={ALLOK_MARK.stroke} strokeLinecap="round" />
            <circle cx={ALLOK_MARK.dot.cx} cy={ALLOK_MARK.dot.cy} r={ALLOK_MARK.dot.r} fill={ALLOK_BLUE} />
          </svg>
        ) : (
          <div
            style={{
              display: "flex",
              width: 52,
              height: 52,
              borderRadius: 16,
              background: accent,
              color: fg,
              alignItems: "center",
              justifyContent: "center",
              fontSize: 26,
              fontWeight: 700,
            }}
          >
            {faviconInitial(branding.name)}
          </div>
        )}
        <span style={{ fontSize: 20, color: "#8a8a8a", letterSpacing: "0.12em" }}>CRM · WHATSAPP</span>
      </div>

      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        <span style={{ fontSize: 92, fontWeight: 600, lineHeight: 1, letterSpacing: "-0.05em" }}>
          {branding.name}
        </span>
        <span style={{ fontSize: 30, color: "#a1a1a3" }}>
          Conversaciones, contactos y ventas en un solo lugar.
        </span>
      </div>
    </div>,
    size
  );
}
