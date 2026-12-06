// @ts-nocheck
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const baseHeaders = {
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
};

function corsHeaders(req) {
  const origin = req?.headers?.get("Origin") || "";
  const configured = (Deno.env.get("ALLOWED_ORIGIN") || "").split(",").map((value) => value.trim()).filter(Boolean);
  const allowed = configured.concat([
    "https://ravecalangi.github.io",
    "http://localhost:3000",
    "http://localhost:5500",
    "http://127.0.0.1:5500",
    "http://localhost:5501",
    "http://127.0.0.1:5501",
  ]);
  return { ...baseHeaders, "Access-Control-Allow-Origin": req ? (origin || allowed[0] || "*") : "*", "Vary": "Origin" };
}

const json = (body, status = 200, req) => new Response(JSON.stringify(body), { status, headers: corsHeaders(req) });
const emailOk = (value) => typeof value === "string" && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value.trim());
const clean = (value, limit = 500) => String(value || "").trim().slice(0, limit);
const orderStatuses = new Set(["order_received", "processing", "packed", "shipped", "delivered", "cancelled", "pending", "confirmed"]);

function adminClient() {
  return createClient(Deno.env.get("SUPABASE_URL"), Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"), { auth: { persistSession: false } });
}

async function currentUser(req) {
  const token = req.headers.get("Authorization")?.replace(/^Bearer\s+/i, "");
  if (!token) return null;
  const client = adminClient();
  const { data } = await client.auth.getUser(token);
  return data.user || null;
}

async function requireAdmin(req) {
  const user = await currentUser(req);
  if (!user) throw new Error("Unauthorized");
  const { data } = await adminClient().from("profiles").select("role,is_active").eq("id", user.id).maybeSingle();
  if (!data || data.role !== "admin" || !data.is_active) throw new Error("Admin access is not enabled for this account. Set this user's profiles.role to admin and profiles.is_active to true.");
  return user;
}

async function sendBrevo(payload) {
  const resendKey = Deno.env.get("RESEND_API_KEY");
  if (resendKey) {
    const from = Deno.env.get("RESEND_FROM") || "AERA Official <onboarding@resend.dev>";
    const toList = (payload.to || []).map(r => typeof r === "string" ? r : r.email).filter(Boolean);
    if (!toList.length) return false;
    const replyTo = payload.replyTo?.email || Deno.env.get("CONTACT_RECIPIENT_EMAIL") || "contactaeraofficial@gmail.com";
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        "Authorization": "Bearer " + resendKey,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        from,
        reply_to: replyTo,
        to: toList,
        subject: payload.subject,
        html: payload.htmlContent
      })
    });
    if (!response.ok) {
      const err = await response.text();
      console.error("Resend error:", err);
      throw new Error("Email delivery failed via Resend.");
    }
    return true;
  }

  const key = Deno.env.get("BREVO_API_KEY");
  if (!key) return false;
  const response = await fetch("https://api.brevo.com/v3/smtp/email", { method: "POST", headers: { "api-key": key, "Content-Type": "application/json" }, body: JSON.stringify(payload) });
  if (!response.ok) throw new Error("Email delivery failed.");
  return true;
}

function sender() {
  return { email: Deno.env.get("BREVO_SENDER_EMAIL") || "contactaeraofficial@gmail.com", name: Deno.env.get("BREVO_SENDER_NAME") || "AERA" };
}

function getLogoUrl() {
  return Deno.env.get("PUBLIC_LOGO_URL") || "https://ravecalangi.github.io/area-new/images/aera-logo-black.png";
}
function getSiteUrl() {
  return Deno.env.get("PUBLIC_SITE_URL") || "https://ravecalangi.github.io/area-new/";
}

function renderOrderConfirmationEmail({ customerName, orderNumber, orderDate, items, subtotal, shipping, vatAmount, vatRate, total, deliveryArea, trackUrl, discountCode, discountAmount }) {
  const itemsRows = items.map((item) => `
    <tr>
      <td style="padding: 16px 0; vertical-align: top;">
        <div class="text-title" style="font-weight: 600; font-size: 15px; color: #242b4b; line-height: 1.35;">${escapeHtml(item.name)}</div>
        ${item.meta ? `<div class="text-muted" style="font-size: 12px; color: #7882a5; margin-top: 3px;">${escapeHtml(item.meta)}</div>` : ""}
        ${item.discount > 0 ? `<div style="font-size: 11px; color: #c2410c; margin-top: 2px;">Sale: -${item.discount}% off regular SRP</div>` : ""}
      </td>
      <td style="padding: 16px 12px; text-align: center; vertical-align: top; white-space: nowrap;">
        <span class="text-muted" style="font-size: 13px; color: #7882a5;">× ${item.qty}</span>
      </td>
      <td style="padding: 16px 0; text-align: right; vertical-align: top; white-space: nowrap;">
        <span class="text-title" style="font-weight: 600; font-size: 15px; color: #242b4b;">₱${(item.price * item.qty).toLocaleString("en-PH", { minimumFractionDigits: 2 })}</span>
      </td>
    </tr>
    <tr>
      <td colspan="3" class="divider" style="border-bottom: 1px solid rgba(56, 65, 104, 0.06); font-size: 0; line-height: 0; height: 1px;">&nbsp;</td>
    </tr>`).join("");

  const netSubtotal = Math.max(0, subtotal - (vatAmount || 0));

  return `<!DOCTYPE html>
<html lang="en" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta http-equiv="X-UA-Compatible" content="IE=edge">
  <meta name="color-scheme" content="light dark">
  <meta name="supported-color-schemes" content="light dark">
  <title>Your AERA Order ${orderNumber}</title>
  <style>
    :root { color-scheme: light dark; supported-color-schemes: light dark; }
    body, table, td, a { -webkit-text-size-adjust: 100%; -ms-text-size-adjust: 100%; }
    table, td { mso-table-lspace: 0pt; mso-table-rspace: 0pt; }
    img { -ms-interpolation-mode: bicubic; border: 0; outline: none; text-decoration: none; }
    body { margin: 0 !important; padding: 0 !important; width: 100% !important; min-width: 100%; background-color: #f7f4ee; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; color: #384168; }
    .brand-logo { display: block; width: 96px; height: auto; margin: 0 auto; }
    @media (prefers-color-scheme: dark) {
      body, .email-bg { background-color: #121520 !important; }
      .card-surface { background-color: #1c2133 !important; border-color: rgba(255, 255, 255, 0.08) !important; }
      .text-title { color: #fdfaf6 !important; }
      .text-body { color: #d2d6e4 !important; }
      .text-muted { color: #8e96b3 !important; }
      .divider { border-color: rgba(255, 255, 255, 0.08) !important; }
      .btn-primary { background-color: #f7f4ee !important; }
      .btn-primary-text { color: #1c2133 !important; }
      .tag-chip { background-color: rgba(255, 255, 255, 0.08) !important; color: #d2d6e4 !important; }
      .footer-text { color: #6e7694 !important; }
      .brand-logo { filter: brightness(0) invert(1) !important; -webkit-filter: brightness(0) invert(1) !important; }
    }
    [data-ogsc] body, [data-ogsc] .email-bg { background-color: #121520 !important; }
    [data-ogsc] .card-surface { background-color: #1c2133 !important; border-color: rgba(255, 255, 255, 0.08) !important; }
    [data-ogsc] .text-title { color: #fdfaf6 !important; }
    [data-ogsc] .text-body { color: #d2d6e4 !important; }
    [data-ogsc] .text-muted { color: #8e96b3 !important; }
    [data-ogsc] .btn-primary { background-color: #f7f4ee !important; }
    [data-ogsc] .btn-primary-text { color: #1c2133 !important; }
    [data-ogsc] .brand-logo { filter: brightness(0) invert(1) !important; }
  </style>
</head>
<body class="email-bg" style="margin: 0; padding: 0; background-color: #f7f4ee; -webkit-font-smoothing: antialiased;">
  <div style="display: none; font-size: 1px; color: #f7f4ee; line-height: 1px; max-height: 0px; max-width: 0px; opacity: 0; overflow: hidden;">
    Thank you for your order, ${escapeHtml(customerName)}. We are preparing your AERA items. Order ${orderNumber}.
  </div>
  <table border="0" cellpadding="0" cellspacing="0" width="100%" role="presentation" class="email-bg" style="background-color: #f7f4ee; table-layout: fixed;">
    <tr>
      <td align="center" style="padding: 40px 16px 50px;">
        <table border="0" cellpadding="0" cellspacing="0" width="100%" style="max-width: 600px;" role="presentation">
          <tr>
            <td align="center" style="padding-bottom: 24px;">
              <a href="${getSiteUrl()}" target="_blank" style="text-decoration: none; display: inline-block;">
                <img src="${getLogoUrl()}" alt="AERA" width="96" height="58" class="brand-logo" style="display:block;width:96px;height:auto;margin:0 auto;border:0;outline:none;" />
              </a>
              <div class="text-muted" style="font-size: 11px; text-transform: uppercase; letter-spacing: 0.22em; color: #6a7499; margin-top: 8px; font-weight: 600;">Stay a little longer</div>
            </td>
          </tr>
          <tr>
            <td class="card-surface" style="background-color: #ffffff; border-radius: 24px; border: 1px solid rgba(56, 65, 104, 0.1); padding: 44px 36px; box-shadow: 0 12px 36px rgba(36, 43, 75, 0.04);">
              <table border="0" cellpadding="0" cellspacing="0" width="100%" role="presentation">
                <tr>
                  <td>
                    <span class="tag-chip" style="display: inline-block; padding: 6px 14px; background-color: #f1ede4; color: #384168; border-radius: 9999px; font-size: 11px; font-weight: 700; letter-spacing: 0.14em; text-transform: uppercase;">
                      Order Received
                    </span>
                    <h1 class="text-title" style="margin: 20px 0 8px; font-size: 26px; line-height: 1.25; font-weight: 600; color: #242b4b; letter-spacing: -0.02em;">
                      Thank you, ${escapeHtml(customerName)}.
                    </h1>
                    <p class="text-body" style="margin: 0 0 24px; font-size: 15px; line-height: 1.6; color: #434c74;">
                      We’ve received your order and payment details. Our team is now verifying your receipt and packing your items with care.
                    </p>
                  </td>
                </tr>
              </table>
              <table border="0" cellpadding="0" cellspacing="0" width="100%" role="presentation" style="background-color: #faf9f7; border-radius: 16px; border: 1px solid rgba(56, 65, 104, 0.08); margin-bottom: 28px;">
                <tr>
                  <td style="padding: 18px 22px;">
                    <table border="0" cellpadding="0" cellspacing="0" width="100%" role="presentation">
                      <tr>
                        <td class="text-muted" style="font-size: 11px; text-transform: uppercase; letter-spacing: 0.12em; color: #7882a5; font-weight: 600; padding-bottom: 4px;">Order Number</td>
                        <td align="right" class="text-muted" style="font-size: 11px; text-transform: uppercase; letter-spacing: 0.12em; color: #7882a5; font-weight: 600; padding-bottom: 4px;">Date</td>
                      </tr>
                      <tr>
                        <td class="text-title" style="font-size: 14px; font-weight: 700; color: #242b4b; font-family: monospace;">${orderNumber}</td>
                        <td align="right" class="text-title" style="font-size: 13px; font-weight: 600; color: #242b4b;">${orderDate}</td>
                      </tr>
                    </table>
                  </td>
                </tr>
              </table>
              <table border="0" cellpadding="0" cellspacing="0" width="100%" role="presentation">
                <tr>
                  <td colspan="3" class="text-muted" style="padding-bottom: 12px; font-size: 12px; text-transform: uppercase; letter-spacing: 0.14em; color: #7882a5; font-weight: 700;">
                    Your Items
                  </td>
                </tr>
                <tr>
                  <td colspan="3" class="divider" style="border-bottom: 1px solid rgba(56, 65, 104, 0.1); font-size: 0; line-height: 0; height: 1px;">&nbsp;</td>
                </tr>
                ${itemsRows}
                <tr>
                  <td colspan="2" class="text-muted" style="padding: 14px 0 4px; font-size: 14px; color: #6a7499;">Subtotal (Net of VAT)</td>
                  <td style="padding: 14px 0 4px; text-align: right; font-size: 14px; color: #242b4b; font-weight: 500;">₱${netSubtotal.toLocaleString("en-PH", { minimumFractionDigits: 2 })}</td>
                </tr>
                ${vatAmount > 0 ? `
                <tr>
                  <td colspan="2" class="text-muted" style="padding: 4px 0; font-size: 14px; color: #6a7499;">12% VAT</td>
                  <td style="padding: 4px 0; text-align: right; font-size: 14px; color: #242b4b; font-weight: 500;">₱${Number(vatAmount).toLocaleString("en-PH", { minimumFractionDigits: 2 })}</td>
                </tr>` : ""}
                <tr>
                  <td colspan="2" class="text-muted" style="padding: 4px 0; font-size: 14px; color: #6a7499;">Shipping (${escapeHtml(deliveryArea || "Standard")})</td>
                  <td style="padding: 4px 0; text-align: right; font-size: 14px; color: #242b4b; font-weight: 500;">₱${shipping.toLocaleString("en-PH", { minimumFractionDigits: 2 })}</td>
                </tr>
                ${discountAmount > 0 ? `
                <tr>
                  <td colspan="2" class="text-muted" style="padding: 4px 0; font-size: 14px; color: #2f6b3f;">Discount${discountCode ? ' (' + escapeHtml(discountCode) + ')' : ''}</td>
                  <td style="padding: 4px 0; text-align: right; font-size: 14px; color: #2f6b3f; font-weight: 500;">-₱${Number(discountAmount).toLocaleString("en-PH", { minimumFractionDigits: 2 })}</td>
                </tr>` : ""}
                <tr>
                  <td colspan="3" class="divider" style="border-bottom: 1px solid rgba(56, 65, 104, 0.14); padding-top: 10px; font-size: 0; line-height: 0; height: 1px;">&nbsp;</td>
                </tr>
                <tr>
                  <td colspan="2" class="text-title" style="padding: 16px 0; font-size: 17px; font-weight: 700; color: #242b4b;">Total Amount</td>
                  <td style="padding: 16px 0; text-align: right; font-size: 20px; font-weight: 700; color: #242b4b;">₱${total.toLocaleString("en-PH", { minimumFractionDigits: 2 })}</td>
                </tr>
              </table>
              <table border="0" cellpadding="0" cellspacing="0" width="100%" role="presentation" style="margin-top: 24px;">
                <tr>
                  <td align="center">
                    <a href="${trackUrl}" target="_blank" class="btn-primary" style="display: inline-block; background-color: #242b4b; color: #ffffff; text-decoration: none; font-size: 15px; font-weight: 600; padding: 16px 38px; border-radius: 9999px; letter-spacing: 0.02em; text-align: center; box-shadow: 0 6px 18px rgba(36, 43, 75, 0.15);">
                      <span class="btn-primary-text" style="color: #ffffff;">Track Order Status &rarr;</span>
                    </a>
                  </td>
                </tr>
                <tr>
                  <td align="center" style="padding-top: 14px;">
                    <span class="text-muted" style="font-size: 12px; color: #7882a5; line-height: 1.5; display: inline-block;">No account needed &bull; Just enter your Order ID anytime on our website</span>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td align="center" style="padding: 36px 20px 0;">
              <table border="0" cellpadding="0" cellspacing="0" role="presentation">
                <tr>
                  <td align="center" style="padding-bottom: 12px;">
                    <a href="https://www.instagram.com/aeraclucofficial" target="_blank" class="footer-text" style="color: #727b9e; font-size: 12px; text-decoration: none; margin: 0 8px;">Instagram</a>
                    <span class="footer-text" style="color: #c4c7d5;">&bull;</span>
                    <a href="https://www.tiktok.com/@aeraclucofficial" target="_blank" class="footer-text" style="color: #727b9e; font-size: 12px; text-decoration: none; margin: 0 8px;">TikTok</a>
                    <span class="footer-text" style="color: #c4c7d5;">&bull;</span>
                    <a href="https://www.facebook.com/thisisaera" target="_blank" class="footer-text" style="color: #727b9e; font-size: 12px; text-decoration: none; margin: 0 8px;">Facebook</a>
                  </td>
                </tr>
                <tr>
                  <td align="center" class="footer-text" style="font-size: 12px; color: #7882a5; line-height: 1.6;">
                    Have questions about your order? Email us at <a href="mailto:contactaeraofficial@gmail.com" style="color: #242b4b; text-decoration: underline;">contactaeraofficial@gmail.com</a>.<br>
                    &copy; 2026 AERA. All rights reserved.
                  </td>
                </tr>
              </table>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

function renderNewsletterEmail({ subject, preheader, title, message, imageUrl, imageCaption, ctaLabel, ctaUrl, unsubscribeEmail }) {
  const safeTitle = escapeHtml(title || subject || "Notes from AERA");
  const safePreheader = escapeHtml(preheader || "A quiet moment with AERA.");
  const paragraphs = (message || "").split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
  const bodyHtml = paragraphs.length
    ? paragraphs.map((p) => `<p class="text-body" style="margin: 0 0 18px; font-size: 15px; line-height: 1.7; color: #434c74;">${escapeHtml(p).replace(/\n/g, "<br>")}</p>`).join("")
    : `<p class="text-body" style="margin: 0 0 18px; font-size: 15px; line-height: 1.7; color: #434c74;">${escapeHtml(message || "")}</p>`;

  const ctaBlock = (ctaLabel && ctaUrl) ? `
    <table border="0" cellpadding="0" cellspacing="0" role="presentation" style="margin: 28px 0 12px;">
      <tr>
        <td align="center" style="border-radius: 9999px; background-color: #384168;" class="btn-primary">
          <a href="${escapeHtml(ctaUrl)}" target="_blank" class="btn-primary-text" style="display: inline-block; padding: 14px 32px; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 13px; font-weight: 600; letter-spacing: 0.12em; text-transform: uppercase; color: #ffffff; text-decoration: none; border-radius: 9999px;">
            ${escapeHtml(ctaLabel)} &rarr;
          </a>
        </td>
      </tr>
    </table>` : "";

  const imageBlock = imageUrl ? `
    <table border="0" cellpadding="0" cellspacing="0" width="100%" role="presentation" style="margin: 18px 0 24px;">
      <tr>
        <td align="center">
          <img src="${escapeHtml(imageUrl)}" alt="${safeTitle}" width="528" style="width: 100%; max-width: 528px; height: auto; border-radius: 14px; display: block; border: 1px solid rgba(56, 65, 104, 0.08);" />
          ${imageCaption ? `<div class="text-muted" style="font-size: 12px; color: #7882a5; margin-top: 8px; text-align: center; font-style: italic;">${escapeHtml(imageCaption)}</div>` : ''}
        </td>
      </tr>
    </table>` : "";

  return `<!DOCTYPE html>
<html lang="en" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta http-equiv="X-UA-Compatible" content="IE=edge">
  <meta name="color-scheme" content="light dark">
  <meta name="supported-color-schemes" content="light dark">
  <title>${escapeHtml(subject)}</title>
  <style>
    :root { color-scheme: light dark; supported-color-schemes: light dark; }
    body, table, td, a { -webkit-text-size-adjust: 100%; -ms-text-size-adjust: 100%; }
    table, td { mso-table-lspace: 0pt; mso-table-rspace: 0pt; }
    img { -ms-interpolation-mode: bicubic; border: 0; outline: none; text-decoration: none; }
    body { margin: 0 !important; padding: 0 !important; width: 100% !important; min-width: 100%; background-color: #f7f4ee; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; color: #384168; }
    .brand-logo { display: block; width: 96px; height: auto; margin: 0 auto; }
    @media (prefers-color-scheme: dark) {
      body, .email-bg { background-color: #121520 !important; }
      .card-surface { background-color: #1c2133 !important; border-color: rgba(255, 255, 255, 0.08) !important; }
      .text-title { color: #fdfaf6 !important; }
      .text-body { color: #d2d6e4 !important; }
      .text-muted { color: #8e96b3 !important; }
      .divider { border-color: rgba(255, 255, 255, 0.08) !important; }
      .btn-primary { background-color: #f7f4ee !important; }
      .btn-primary-text { color: #1c2133 !important; }
      .tag-chip { background-color: rgba(255, 255, 255, 0.08) !important; color: #d2d6e4 !important; }
      .footer-text { color: #6e7694 !important; }
      .brand-logo { filter: brightness(0) invert(1) !important; -webkit-filter: brightness(0) invert(1) !important; }
    }
    [data-ogsc] body, [data-ogsc] .email-bg { background-color: #121520 !important; }
    [data-ogsc] .card-surface { background-color: #1c2133 !important; border-color: rgba(255, 255, 255, 0.08) !important; }
    [data-ogsc] .text-title { color: #fdfaf6 !important; }
    [data-ogsc] .text-body { color: #d2d6e4 !important; }
    [data-ogsc] .text-muted { color: #8e96b3 !important; }
    [data-ogsc] .btn-primary { background-color: #f7f4ee !important; }
    [data-ogsc] .btn-primary-text { color: #1c2133 !important; }
    [data-ogsc] .brand-logo { filter: brightness(0) invert(1) !important; }
  </style>
</head>
<body class="email-bg" style="margin: 0; padding: 0; background-color: #f7f4ee; -webkit-font-smoothing: antialiased;">
  <div style="display: none; font-size: 1px; color: #f7f4ee; line-height: 1px; max-height: 0px; max-width: 0px; opacity: 0; overflow: hidden;">
    ${safePreheader}
    &#847; &#847; &#847; &#847; &#847; &#847; &#847; &#847; &#847; &#847; &#847; &#847; &#847; &#847; &#847;
  </div>
  <table border="0" cellpadding="0" cellspacing="0" width="100%" role="presentation" class="email-bg" style="background-color: #f7f4ee; table-layout: fixed;">
    <tr>
      <td align="center" style="padding: 40px 16px 50px;">
        <table border="0" cellpadding="0" cellspacing="0" width="100%" style="max-width: 600px;" role="presentation">
          <tr>
            <td align="center" style="padding-bottom: 24px;">
              <a href="${getSiteUrl()}" target="_blank" style="text-decoration: none; display: inline-block;">
                <img src="${getLogoUrl()}" alt="AERA" width="96" height="58" class="brand-logo" style="display:block;width:96px;height:auto;margin:0 auto;border:0;outline:none;" />
              </a>
              <div class="text-muted" style="font-size: 11px; text-transform: uppercase; letter-spacing: 0.22em; color: #6a7499; margin-top: 8px; font-weight: 600;">Stay a little longer</div>
            </td>
          </tr>
          <tr>
            <td class="card-surface" style="background-color: #ffffff; border-radius: 24px; border: 1px solid rgba(56, 65, 104, 0.1); padding: 44px 36px; box-shadow: 0 12px 36px rgba(36, 43, 75, 0.04);">
              <table border="0" cellpadding="0" cellspacing="0" width="100%" role="presentation">
                <tr>
                  <td>
                    <span class="tag-chip" style="display: inline-block; padding: 6px 14px; background-color: #f1ede4; color: #384168; border-radius: 9999px; font-size: 11px; font-weight: 700; letter-spacing: 0.14em; text-transform: uppercase;">
                      AERA Bulletin
                    </span>
                    <h1 class="text-title" style="margin: 20px 0 16px; font-size: 26px; line-height: 1.3; font-weight: 600; color: #242b4b; letter-spacing: -0.02em;">
                      ${safeTitle}
                    </h1>
                  </td>
                </tr>
              </table>
              ${imageBlock}
              <table border="0" cellpadding="0" cellspacing="0" width="100%" role="presentation" style="margin-top: 10px;">
                <tr>
                  <td>
                    ${bodyHtml}
                    ${ctaBlock}
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td align="center" style="padding: 32px 20px 0;">
              <table border="0" cellpadding="0" cellspacing="0" role="presentation">
                <tr>
                  <td align="center" style="padding-bottom: 12px;">
                    <a href="https://www.instagram.com/aeraclucofficial" target="_blank" class="footer-text" style="color: #727b9e; font-size: 12px; text-decoration: none; margin: 0 8px;">Instagram</a>
                    <span class="footer-text" style="color: #c4c7d5;">&bull;</span>
                    <a href="https://www.tiktok.com/@aeraclucofficial" target="_blank" class="footer-text" style="color: #727b9e; font-size: 12px; text-decoration: none; margin: 0 8px;">TikTok</a>
                    <span class="footer-text" style="color: #c4c7d5;">&bull;</span>
                    <a href="https://www.facebook.com/thisisaera" target="_blank" class="footer-text" style="color: #727b9e; font-size: 12px; text-decoration: none; margin: 0 8px;">Facebook</a>
                  </td>
                </tr>
                <tr>
                  <td align="center" class="footer-text" style="font-size: 12px; color: #7882a5; line-height: 1.6;">
                    You’re receiving this because you subscribed to AERA newsletter.<br>
                    &copy; 2026 AERA. All rights reserved.
                  </td>
                </tr>
              </table>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

function escapeHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function renderContactInquiryEmail({ name, email, phone, subject, message }) {
  const logoUrl = getLogoUrl();
  const siteUrl = getSiteUrl();
  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <style>
    body { background-color: #f7f4ee; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; margin: 0; padding: 24px; color: #384168; }
    .card { max-width: 600px; margin: 0 auto; background: #ffffff; border-radius: 20px; border: 1px solid rgba(56,65,104,0.12); padding: 36px 32px; box-shadow: 0 8px 30px rgba(36,43,75,0.05); }
    .title { font-size: 22px; font-weight: 700; color: #242b4b; margin: 12px 0 20px; }
    .chip { display: inline-block; padding: 5px 12px; background: #e8ecf6; color: #242b4b; border-radius: 999px; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.1em; }
    .meta-box { background: #faf9f7; border-radius: 12px; padding: 16px 20px; margin-bottom: 24px; border: 1px solid rgba(56,65,104,0.06); }
    .meta-row { margin: 6px 0; font-size: 14px; }
    .meta-label { font-weight: 600; color: #727b9e; display: inline-block; width: 80px; }
    .msg-body { font-size: 15px; line-height: 1.7; color: #384168; white-space: pre-wrap; background: #faf9f7; border-left: 3px solid #384168; padding: 12px 18px; margin: 16px 0; border-radius: 0 8px 8px 0; }
  </style>
</head>
<body>
  <div style="text-align: center; margin-bottom: 20px;">
    <a href="${siteUrl}" target="_blank" style="text-decoration:none;">
      <img src="${logoUrl}" alt="AERA" width="96" height="58" style="display:block;width:96px;height:auto;margin:0 auto;border:0;" />
    </a>
  </div>
  <div class="card">
    <span class="chip">New Website Inquiry</span>
    <h1 class="title">${escapeHtml(subject)}</h1>
    <div class="meta-box">
      <div class="meta-row"><span class="meta-label">From:</span> <b>${escapeHtml(name)}</b></div>
      <div class="meta-row"><span class="meta-label">Email:</span> <a href="mailto:${escapeHtml(email)}" style="color:#384168;">${escapeHtml(email)}</a></div>
      <div class="meta-row"><span class="meta-label">Phone:</span> ${escapeHtml(phone || "Not provided")}</div>
      <div class="meta-row"><span class="meta-label">Received:</span> ${new Date().toLocaleString("en-PH", { dateStyle: "medium", timeStyle: "short" })}</div>
    </div>
    <div style="font-weight: 600; font-size: 12px; text-transform: uppercase; letter-spacing: 0.1em; color: #727b9e;">Customer Message:</div>
    <div class="msg-body">${escapeHtml(message)}</div>
    <div style="text-align: center; margin-top: 28px;">
      <a href="mailto:${escapeHtml(email)}?subject=Re: ${encodeURIComponent(subject)}" style="display:inline-block;padding:12px 28px;background:#384168;color:#ffffff;text-decoration:none;border-radius:999px;font-size:13px;font-weight:600;">Reply Directly to Customer</a>
    </div>
  </div>
</body>
</html>`;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders(req) });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405, req);

  try {
    const { action, ...body } = await req.json();
    const db = adminClient();

    if (action === "get-branding" || action === "get-logo") {
      return json({
        logoUrl: getLogoUrl(),
        siteUrl: getSiteUrl(),
        brandName: "AERA",
        tagline: "Stay a little longer"
      });
    }

    if (action === "create-order") {
      const customer = body.customer || {}, delivery = body.delivery || {}, items = Array.isArray(body.items) ? body.items : [];
      if (!emailOk(customer.email) || clean(customer.name, 120).length < 2 || !items.length) {
        return json({ error: "Please provide a valid customer email, name, and order items." }, 400);
      }
      const normalizedItems = items.slice(0, 30).map((item) => ({
        id: clean(item.id, 100),
        name: clean(item.name, 150),
        qty: Math.max(1, Math.min(99, Number(item.qty) || 1)),
        price: Math.max(0, Number(item.price) || 0),
        meta: clean(item.meta, 150),
        img: clean(item.img, 1000)
      }));
      if (normalizedItems.some((item) => !item.name || !Number.isFinite(item.price))) {
        return json({ error: "Invalid order items." }, 400);
      }

      // Independent product price & active discount validation from DB
      const { data: dbProducts } = await db.from("products").select("id,name,price,discount,discount_type,active");
      let calculatedSubtotal = 0;
      const verifiedItems = normalizedItems.map((item) => {
        const match = dbProducts?.find((p) => (item.id && p.id === item.id) || p.name.toLowerCase() === item.name.toLowerCase());
        let unitPrice = item.price;
        let originalPrice = item.price;
        let appliedDiscount = 0;
        if (match) {
          originalPrice = Number(match.price) || 0;
          const disc = Number(match.discount) || 0;
          if (disc > 0) {
            appliedDiscount = disc;
            if (match.discount_type === "fixed") {
              unitPrice = Math.max(0, originalPrice - disc);
            } else {
              unitPrice = Math.max(0, originalPrice * (1 - disc / 100));
            }
          } else {
            unitPrice = originalPrice;
          }
        }
        unitPrice = Math.round(unitPrice * 100) / 100;
        calculatedSubtotal += unitPrice * item.qty;
        return {
          ...item,
          price: unitPrice,
          originalPrice,
          discount: appliedDiscount
        };
      });
      calculatedSubtotal = Math.round(calculatedSubtotal * 100) / 100;

      // Independent GGX shipping calculation (Origin: Greater Metro Manila)
      const deliveryCity = clean(delivery.city, 120).toLowerCase();
      const deliveryArea = clean(delivery.area, 60).toLowerCase();
      let validatedShipping = 150; // default Luzon fallback

      const { data: zones } = await db.from("shipping_zones").select("code,name,rate,cities,is_active");
      if (deliveryArea === "mm" || deliveryArea === "metro manila" ||
          ["caloocan", "las piñas", "makati", "malabon", "mandaluyong", "manila", "marikina", "muntinlupa", "navotas", "parañaque", "pasay", "pasig", "quezon city", "san juan", "taguig", "valenzuela", "pateros"].some((c) => deliveryCity.includes(c))) {
        validatedShipping = 80;
      } else if (deliveryArea === "cavite" || ["bacoor", "dasmarinas", "dasmariñas", "general trias", "imus", "tanza", "trece martires"].some((c) => deliveryCity.includes(c))) {
        validatedShipping = 150;
      } else if (deliveryArea === "rizal" || ["antipolo", "cainta", "san mateo", "taytay", "binangonan", "rodriguez"].some((c) => deliveryCity.includes(c))) {
        validatedShipping = 150;
      } else if (deliveryArea === "bulacan" || ["balagtas", "baliuag", "bulacan", "guiguinto", "malolos", "plaridel", "pulilan"].some((c) => deliveryCity.includes(c))) {
        validatedShipping = 150;
      } else if (deliveryArea === "visayas") {
        validatedShipping = 180;
      } else if (deliveryArea === "mindanao") {
        validatedShipping = 200;
      } else if (deliveryArea === "luzon") {
        validatedShipping = 150;
      }

      if (zones && zones.length) {
        const matched = zones.find((z) => z.is_active && (z.code === deliveryArea || (Array.isArray(z.cities) && z.cities.some((c) => deliveryCity.includes(c.toLowerCase())))));
        if (matched) {
          validatedShipping = Number(matched.rate) || validatedShipping;
        }
      }

      // Check site_content for free shipping threshold
      const { data: freeShipSetting } = await db.from("site_content").select("value").eq("key", "shipping_free_over").maybeSingle();
      const freeShipThreshold = Number(freeShipSetting?.value) || 0;
      if (freeShipThreshold > 0 && calculatedSubtotal >= freeShipThreshold) {
        validatedShipping = 0;
      }

      // VAT calculation (12% default, inclusive for PH retail)
      const vatRate = 12;
      const netSubtotal = Math.round((calculatedSubtotal / (1 + vatRate / 100)) * 100) / 100;
      const vatAmount = Math.round((calculatedSubtotal - netSubtotal) * 100) / 100;

      // ── DISCOUNT CODE VALIDATION ──
      let discountCode = null;
      let discountAmount = 0;
      const rawCode = clean(body.discountCode, 60).toUpperCase().replace(/\s/g, "");
      if (rawCode) {
        const { data: codeRow } = await db.from("discount_codes")
          .select("*")
          .eq("code", rawCode)
          .eq("is_active", true)
          .maybeSingle();

        if (codeRow) {
          // Check expiry
          const expired = codeRow.expires_at && new Date(codeRow.expires_at) < new Date();
          // Check max uses
          const maxed = codeRow.max_uses > 0 && codeRow.used_count >= codeRow.max_uses;
          // Check min order
          const belowMin = codeRow.min_order > 0 && calculatedSubtotal < codeRow.min_order;
          // Check per-email one-time use (for newsletter codes)
          let emailUsed = false;
          if (codeRow.once_per_email) {
            const customerEmail = clean(customer.email, 254).toLowerCase();
            const { data: usageRow } = await db.from("discount_code_usage")
              .select("id")
              .eq("code", rawCode)
              .eq("customer_email", customerEmail)
              .maybeSingle();
            emailUsed = !!usageRow;
          }

          if (!expired && !maxed && !belowMin && !emailUsed) {
            discountCode = rawCode;
            if (codeRow.type === "fixed") {
              discountAmount = Math.min(Number(codeRow.value) || 0, calculatedSubtotal);
            } else {
              discountAmount = Math.round(calculatedSubtotal * ((Number(codeRow.value) || 0) / 100) * 100) / 100;
            }
            discountAmount = Math.round(discountAmount * 100) / 100;
          }
        }
      }

      const discountedSubtotal = Math.max(0, Math.round((calculatedSubtotal - discountAmount) * 100) / 100);
      const total = discountedSubtotal + validatedShipping;

      const orderNumber = `AERA-${new Date().getUTCFullYear()}-${crypto.randomUUID().replaceAll("-", "").slice(0, 10).toUpperCase()}`;
      const trackingToken = crypto.randomUUID() + crypto.randomUUID();
      const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(trackingToken));
      const tokenHash = Array.from(new Uint8Array(hash)).map((byte) => byte.toString(16).padStart(2, "0")).join("");
      let receiptPath = null;
      if (body.receipt) {
        const mime = clean(body.receipt.mime, 80);
        const encoded = clean(body.receipt.base64, 14_000_000);
        if (!/^image\/(jpeg|png|webp)$/.test(mime) || !encoded || encoded.length > 13_981_016) {
          return json({ error: "Receipt must be a JPEG, PNG, or WebP under 10 MB." }, 400);
        }
        const bytes = Uint8Array.from(atob(encoded), char => char.charCodeAt(0));
        if (bytes.byteLength > 10 * 1024 * 1024) return json({ error: "Receipt must be under 10 MB." }, 400);
        const extension = mime === "image/jpeg" ? "jpg" : mime.split("/")[1];
        receiptPath = `${orderNumber}.${extension}`;
        const { error: receiptError } = await db.storage.from("receipts").upload(receiptPath, bytes, { contentType: mime, upsert: false });
        if (receiptError) throw new Error("Receipt upload failed.");
      }

      const { data: order, error } = await db.from("orders").insert({
        order_number: orderNumber,
        customer_name: clean(customer.name, 120),
        customer_email: clean(customer.email, 254).toLowerCase(),
        customer_phone: clean(customer.phone, 30),
        street: clean(delivery.street, 200),
        barangay: clean(delivery.barangay, 120),
        city: clean(delivery.city, 120),
        province: clean(delivery.area, 60),
        zip: clean(delivery.zip, 20),
        delivery_notes: clean(delivery.note, 500),
        items: verifiedItems,
        subtotal: calculatedSubtotal,
        discount_code: discountCode,
        discount_amount: discountAmount,
        shipping: validatedShipping,
        vat_rate: vatRate,
        vat_amount: vatAmount,
        total,
        payment_method: clean(body.paymentMethod, 50),
        receipt_url: receiptPath,
        status: "order_received",
        tracking_token_hash: tokenHash,
        status_updated_at: new Date().toISOString()
      }).select("id,order_number,created_at,total,status").single();
      if (error) throw error;

      // Record discount code usage
      if (discountCode) {
        // Increment used_count via RPC or fallback to manual update
        try {
          const { error: rpcError } = await db.rpc("increment_discount_used_count", { p_code: discountCode });
          if (rpcError) {
            // Fallback: manual increment
            const { data: dc } = await db.from("discount_codes").select("used_count").eq("code", discountCode).single();
            if (dc) {
              await db.from("discount_codes").update({ used_count: (dc.used_count || 0) + 1 }).eq("code", discountCode);
            }
          }
        } catch (err) {
          console.error("Discount code increment failed:", err);
        }
        // Record per-email usage (skip for reseller codes)
        const { data: usedCodeRow } = await db.from("discount_codes").select("source,reseller_id").eq("code", discountCode).maybeSingle();
        const isResellerUsage = usedCodeRow?.source === "reseller" && usedCodeRow?.reseller_id;
        if (!isResellerUsage) {
          const customerEmailLower = clean(customer.email, 254).toLowerCase();
          try {
            await db.from("discount_code_usage").insert({
              code: discountCode,
              customer_email: customerEmailLower,
              order_number: orderNumber
            });
          } catch (err) {
            console.error("Discount usage log failed:", err);
          }
        }
        /* Deduct from reseller balance (remaining to consume) */
        if (isResellerUsage) {
          try {
            const { data: rb } = await db.from("reseller_balances").select("balance,monthly_spent,monthly_reset_date").eq("reseller_id", usedCodeRow.reseller_id).maybeSingle();
            const currentMonthStart = new Date(new Date().getFullYear(), new Date().getMonth(), 1).toISOString().slice(0, 10);
            const needsReset = rb?.monthly_reset_date && rb.monthly_reset_date < currentMonthStart;
            const currentBalance = needsReset ? (rb?.balance || 0) : Number(rb?.balance || 0);
            const newBalance = Math.max(0, Math.round((currentBalance - discountedSubtotal) * 100) / 100);
            const newSpent = Math.round(((needsReset ? 0 : Number(rb?.monthly_spent || 0)) + discountedSubtotal) * 100) / 100;
            await db.from("reseller_balances").update({
              balance: newBalance,
              monthly_spent: newSpent,
              monthly_reset_date: needsReset ? currentMonthStart : rb.monthly_reset_date,
              updated_at: new Date().toISOString()
            }).eq("reseller_id", usedCodeRow.reseller_id);
            /* Log the deduction */
            await db.from("reseller_balance_transactions").insert({
              reseller_id: usedCodeRow.reseller_id,
              transaction_type: "debit",
              amount: discountedSubtotal,
              description: `Order ${orderNumber}`,
              balance_after: newBalance
            });
          } catch (err) {
            console.error("Reseller balance deduction failed:", err);
          }
        }
      }
      await db.from("order_status_history").insert({ order_id: order.id, status: "order_received", note: "Order received" });
      const trackUrl = `${Deno.env.get("PUBLIC_SITE_URL") || "https://ravecalangi.github.io/area-new"}/track-order.html`;
      const luxuryHtml = renderOrderConfirmationEmail({
        customerName: clean(customer.name, 120),
        orderNumber,
        orderDate: new Date().toLocaleDateString("en-PH", { month: "short", day: "numeric", year: "numeric" }),
        items: verifiedItems,
        subtotal: calculatedSubtotal,
        shipping: validatedShipping,
        vatAmount,
        vatRate,
        total,
        deliveryArea: [clean(delivery.barangay, 120), clean(delivery.city, 120), clean(delivery.area, 60)].filter(Boolean).join(", "),
        trackUrl,
        discountCode,
        discountAmount
      });
      const emailSent = await sendBrevo({ sender: sender(), to: [{ email: clean(customer.email, 254) }], subject: `AERA — Order Received ${orderNumber}`, htmlContent: luxuryHtml }).catch(function(emailErr) {
        console.error("Order confirmation email failed (order still saved):", emailErr?.message || emailErr);
        return false;
      });

      // Admin notification — fire and forget
      const adminEmail = Deno.env.get("CONTACT_RECIPIENT_EMAIL") || "contactaeraofficial@gmail.com";
      const adminHtml = `<div style="font-family:sans-serif;max-width:560px;margin:auto;color:#384168;line-height:1.6">
        <h2 style="margin-bottom:4px">New Order Received 🛍️</h2>
        <p style="margin:0 0 16px;font-size:13px;color:#727b9e">A customer just placed an order on AERA.</p>
        <table style="width:100%;border-collapse:collapse;font-size:14px;margin-bottom:16px">
          <tr><td style="padding:6px 0;color:#727b9e;width:120px">Order No.</td><td style="padding:6px 0;font-weight:700;font-family:monospace">${escapeHtml(orderNumber)}</td></tr>
          <tr><td style="padding:6px 0;color:#727b9e">Customer</td><td style="padding:6px 0">${escapeHtml(clean(customer.name, 120))}</td></tr>
          <tr><td style="padding:6px 0;color:#727b9e">Email</td><td style="padding:6px 0">${escapeHtml(clean(customer.email, 254))}</td></tr>
          <tr><td style="padding:6px 0;color:#727b9e">Phone</td><td style="padding:6px 0">${escapeHtml(clean(customer.phone, 30))}</td></tr>
          <tr><td style="padding:6px 0;color:#727b9e">Delivery</td><td style="padding:6px 0">${escapeHtml([clean(delivery.street,200), clean(delivery.barangay,120), clean(delivery.city,120), clean(delivery.area,60)].filter(Boolean).join(", "))}</td></tr>
          <tr><td style="padding:6px 0;color:#727b9e">Payment</td><td style="padding:6px 0">${escapeHtml(clean(body.paymentMethod, 50))}</td></tr>
          <tr><td style="padding:6px 0;color:#727b9e">Total</td><td style="padding:6px 0;font-weight:700;font-size:16px">₱${total.toLocaleString("en-PH", { minimumFractionDigits: 2 })}</td></tr>
        </table>
        <table style="width:100%;border-collapse:collapse;font-size:13px;margin-bottom:20px;border-top:1px solid #e8ecf6">
          ${verifiedItems.map(item => `<tr><td style="padding:6px 0;border-bottom:1px solid #f0f0f0">${escapeHtml(item.name)}${item.meta ? ` <span style="color:#999">(${escapeHtml(item.meta)})</span>` : ""}</td><td style="padding:6px 0;border-bottom:1px solid #f0f0f0;text-align:right">×${item.qty} — ₱${(item.price * item.qty).toLocaleString("en-PH", { minimumFractionDigits: 2 })}</td></tr>`).join("")}
        </table>
        <a href="${Deno.env.get("PUBLIC_SITE_URL") || "https://ravecalangi.github.io/area-new"}/admin.html" style="display:inline-block;padding:12px 28px;background:#384168;color:#fff;text-decoration:none;border-radius:999px;font-size:13px;font-weight:600">View in Admin Dashboard →</a>
        <p style="margin-top:20px;font-size:12px;color:#999">This is an automated notification from AERA.</p>
      </div>`;
      sendBrevo({
        sender: sender(),
        to: [{ email: adminEmail }],
        subject: `New Order: ${orderNumber} — ₱${total.toLocaleString("en-PH", { minimumFractionDigits: 2 })} (${clean(customer.name, 60)})`,
        htmlContent: adminHtml
      }).catch((err) => console.error("Admin order notification failed:", err?.message || err));

      // Auto-subscribe customer to newsletter if opted in
      if (body.subscribeToNewsletter === true) {
        db.from("newsletter_subscribers")
          .upsert({ email: clean(customer.email, 254).toLowerCase(), status: "subscribed" }, { onConflict: "email" })
          .then(() => {})
          .catch((err) => console.error("Auto-subscribe notice:", err));
      }

      return json({ orderNumber, trackingToken, orderDate: order.created_at, total, discountCode, discountAmount, status: "order_received", emailSent }, 201);
    }

    if (action === "track-order") {
      const orderNumber = clean(body.orderNumber, 40).toUpperCase();
      const email = clean(body.email, 254).toLowerCase();
      if (!/^[A-Z0-9-]{10,40}$/i.test(orderNumber)) return json({ error: "Enter a valid Order ID." }, 400);
      if (!email || !emailOk(email)) return json({ error: "Enter your order ID and the email used at checkout." }, 400);
      const { data: order } = await db.from("orders").select("id,order_number,created_at,status,status_updated_at,items,subtotal,total,shipping,vat_amount,discount_code,discount_amount").eq("order_number", orderNumber).eq("customer_email", email).maybeSingle();
      if (!order) return json({ error: "We could not find an order matching that ID and email combination." }, 404);
      const { data: history } = await db.from("order_status_history").select("status,note,created_at").eq("order_id", order.id).order("created_at", { ascending: true });
      return json({ order: { ...order, history: history || [] } });
    }

    if (action === "admin-list-orders") {
      await requireAdmin(req);
      const { data, error } = await db.from("orders").select("*").order("created_at", { ascending: false });
      if (error) throw error;
      return json({ orders: data || [] });
    }

    if (action === "admin-list-blogs") {
      await requireAdmin(req);
      const { data, error } = await db.from("blogs").select("*").order("created_at", { ascending: false });
      if (error) throw error;
      return json({ blogs: data || [] });
    }

    if (action === "admin-save-blog") {
      await requireAdmin(req);
      const title = clean(body.title, 180);
      const slug = clean(body.slug, 180).toLowerCase();
      if (!title || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) return json({ error: "Provide a title and valid slug." }, 400);
      const payload = {
        title,
        slug,
        excerpt: clean(body.excerpt, 500),
        category: clean(body.category, 80),
        featured_image_url: clean(body.featuredImageUrl, 1200),
        content: clean(body.content, 50_000),
        status: ["draft", "published", "scheduled"].includes(body.status) ? body.status : "draft",
        featured: body.featured === true,
        scheduled_at: body.scheduledAt || null,
        published_at: body.status === "published" ? (body.publishedAt || new Date().toISOString()) : null,
      };
      const query = body.blogId ? db.from("blogs").update(payload).eq("id", clean(body.blogId, 80)) : db.from("blogs").insert(payload);
      const { data, error } = await query.select("*").single();
      if (error) throw error;
      return json({ blog: data });
    }

    if (action === "admin-delete-blog") {
      await requireAdmin(req);
      const { error } = await db.from("blogs").delete().eq("id", clean(body.blogId, 80));
      if (error) throw error;
      return json({ ok: true });
    }

    if (action === "admin-update-content") {
      await requireAdmin(req);
      const updates = Array.isArray(body.content) ? body.content.slice(0, 100) : [];
      for (const row of updates) {
        const key = clean(row?.key, 100);
        if (!/^[a-z0-9_]+$/.test(key)) return json({ error: "Invalid content key." }, 400);
        const { error } = await db.from("site_content").upsert({ key, value: clean(row?.value, 20_000), updated_at: new Date().toISOString() }, { onConflict: "key" });
        if (error) throw error;
      }
      return json({ ok: true });
    }

    if (action === "subscribe") {
      const email = clean(body.email, 254).toLowerCase();
      if (!emailOk(email)) return json({ error: "Enter a valid email address." }, 400);
      await db.from("newsletter_subscribers").upsert({ email, status: "subscribed" }, { onConflict: "email" });

      // Fetch active newsletter welcome discount code
      const { data: welcomeCode } = await db.from("discount_codes")
        .select("code,value,type")
        .eq("source", "newsletter")
        .eq("is_active", true)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();

      // Save which code this subscriber received
      if (welcomeCode) {
        await db.from("newsletter_subscribers")
          .update({ welcome_code: welcomeCode.code })
          .eq("email", email)
          .is("welcome_code", null); // only set if not already set (don't overwrite)
      }

      const discountNote = welcomeCode
        ? "\n\nHere's a little welcome gift \u2014 use the code below at checkout for " + (welcomeCode.type === "fixed" ? "\u20b1" + welcomeCode.value + " off" : welcomeCode.value + "% off") + " your first order."
        : "\n\nTake your time, breathe, and stay a little longer.";

      const welcomeHtml = renderNewsletterEmail({
        subject: "Welcome to AERA Circle" + (welcomeCode ? " \u2014 your welcome gift inside" : ""),
        title: "Welcome to our ritual.",
        message: "Thank you for joining AERA Circle. We're glad to have you with us for quiet rituals, new releases, and subscriber-only notes." + discountNote,
        ctaLabel: welcomeCode ? "Shop & use your code" : "Explore the Collection",
        ctaUrl: getSiteUrl() + "shop.html"
      });

      sendBrevo({
        sender: sender(),
        to: [{ email }],
        subject: "Welcome to AERA Circle" + (welcomeCode ? " \u2014 your welcome gift inside" : ""),
        htmlContent: welcomeHtml
      }).catch((err) => console.error("Welcome email notice:", err));

      return json({
        message: "You're on the list.",
        discountCode: welcomeCode ? welcomeCode.code : null,
        discountValue: welcomeCode ? welcomeCode.value : null,
        discountType: welcomeCode ? welcomeCode.type : null
      });
    }
    if (action === "contact") {
      const email = clean(body.email, 254).toLowerCase();
      const name = clean(body.name, 120);
      const subject = clean(body.subject, 160) || "General Inquiry";
      const message = clean(body.message, 4000);
      const phone = clean(body.phone, 40);

      if (!emailOk(email) || name.length < 2 || message.length < 3) {
        return json({ error: "Please provide your name, valid email, and your message." }, 400);
      }

      // 1. Immediately log inquiry to contact_inquiries table so no message is lost
      let inquiryId = null;
      try {
        const { data: inq } = await db.from("contact_inquiries").insert({
          name, email, phone, subject, message, email_sent: false
        }).select("id").single();
        if (inq) inquiryId = inq.id;
      } catch (err) {
        console.error("Inquiry logging notice:", err);
      }

      // 2. Deliver email notification
      const recipient = Deno.env.get("CONTACT_RECIPIENT_EMAIL") || "contactaeraofficial@gmail.com";
      const inquiryHtml = renderContactInquiryEmail({ name, email, phone, subject, message });
      let emailSent = false;
      try {
        emailSent = await sendBrevo({
          sender: sender(),
          replyTo: { email, name },
          to: [{ email: recipient }],
          subject: `AERA Contact Inquiry — ${subject}`,
          htmlContent: inquiryHtml,
          textContent: `Customer Contact Inquiry\n-----------------------\nFrom: ${name} <${email}>\nPhone: ${phone || "N/A"}\nSubject: ${subject}\nSubmitted: ${new Date().toISOString()}\n\nMessage:\n${message}`
        });
        if (emailSent && inquiryId) {
          await db.from("contact_inquiries").update({ email_sent: true }).eq("id", inquiryId);
        }
      } catch (err) {
        console.error("Contact email delivery notice:", err);
      }

      return json({
        message: emailSent
          ? "Your message has been sent successfully. We'll get back to you soon."
          : "Your message was received and logged. Our team will get back to you soon."
      });
    }

    // ── REVIEWS API ──
    if (action === "submit-review") {
      const customerName = clean(body.customerName || body.name, 120);
      const customerEmail = clean(body.customerEmail || body.email, 254).toLowerCase();
      const rating = Math.max(1, Math.min(5, parseInt(body.rating, 10) || 5));
      const reviewTitle = clean(body.reviewTitle || body.title, 200);
      const reviewContent = clean(body.reviewContent || body.content || body.message, 2000);
      const productId = clean(body.productId, 100) || null;
      const productName = clean(body.productName, 200) || null;

      if (!customerName || customerName.length < 2 || !emailOk(customerEmail) || !reviewContent || reviewContent.length < 3) {
        return json({ error: "Please provide your name, valid email, and your review." }, 400);
      }

      // Check if reviews are globally enabled in site_content
      const { data: setting } = await db.from("site_content").select("value").eq("key", "reviews_enabled").maybeSingle();
      if (setting && setting.value === "false") {
        return json({ error: "Product reviews are currently not accepting submissions." }, 403);
      }

      const { data, error } = await db.from("reviews").insert({
        product_id: productId,
        product_name: productName,
        customer_name: customerName,
        customer_email: customerEmail,
        rating,
        review_title: reviewTitle,
        review_content: reviewContent,
        status: "pending",
        is_visible: true
      }).select("id,customer_name,rating,created_at").single();

      if (error) throw error;
      return json({ message: "Thank you! Your review has been submitted for moderation.", review: data }, 201);
    }

    if (action === "admin-list-reviews") {
      await requireAdmin(req);
      const { data, error } = await db.from("reviews").select("*").order("created_at", { ascending: false });
      if (error) throw error;
      return json({ reviews: data || [] });
    }

    if (action === "admin-update-review") {
      const user = await requireAdmin(req);
      const id = clean(body.id, 100);
      if (!id) return json({ error: "Review ID is required." }, 400);
      const updates = {
        updated_at: new Date().toISOString(),
        updated_by: user.id
      };
      if (body.rating !== undefined) updates.rating = Math.max(1, Math.min(5, parseInt(body.rating, 10) || 5));
      if (body.reviewTitle !== undefined) updates.review_title = clean(body.reviewTitle, 200);
      if (body.reviewContent !== undefined) updates.review_content = clean(body.reviewContent, 2000);
      if (body.status && ["pending", "approved", "rejected"].includes(body.status)) updates.status = body.status;
      if (typeof body.isVisible === "boolean") updates.is_visible = body.isVisible;

      const { data, error } = await db.from("reviews").update(updates).eq("id", id).select().single();
      if (error) throw error;
      return json({ message: "Review updated successfully.", review: data });
    }

    if (action === "admin-delete-review") {
      await requireAdmin(req);
      const id = clean(body.id, 100);
      if (!id) return json({ error: "Review ID is required." }, 400);
      const { error } = await db.from("reviews").delete().eq("id", id);
      if (error) throw error;
      return json({ ok: true, message: "Review deleted successfully." });
    }

    if (action === "admin-toggle-reviews-global") {
      await requireAdmin(req);
      const enabled = body.enabled === true || body.enabled === "true";
      const { error } = await db.from("site_content").upsert({
        key: "reviews_enabled",
        value: enabled ? "true" : "false",
        updated_at: new Date().toISOString()
      }, { onConflict: "key" });
      if (error) throw error;
      return json({ message: `Public reviews ${enabled ? 'enabled' : 'disabled'} successfully.`, enabled });
    }

    // ── SHIPPING ZONES API ──
    if (action === "admin-list-shipping-zones") {
      await requireAdmin(req);
      const { data, error } = await db.from("shipping_zones").select("*").order("sort_order", { ascending: true });
      if (error) throw error;
      return json({ zones: data || [] });
    }

    if (action === "admin-save-shipping-zone") {
      await requireAdmin(req);
      const code = clean(body.code, 40).toLowerCase();
      const name = clean(body.name, 100);
      const rate = Math.max(0, Number(body.rate) || 0);
      const cities = Array.isArray(body.cities) ? body.cities.map((c) => clean(c, 100)).filter(Boolean) : [];
      const description = clean(body.description, 250);
      const isActive = body.isActive !== false;
      const sortOrder = parseInt(body.sortOrder, 10) || 50;

      if (!code || !name) return json({ error: "Zone code and name are required." }, 400);
      const { data, error } = await db.from("shipping_zones").upsert({
        code,
        name,
        rate,
        cities,
        description,
        is_active: isActive,
        sort_order: sortOrder,
        updated_at: new Date().toISOString()
      }, { onConflict: "code" }).select().single();
      if (error) throw error;
      return json({ message: "Shipping zone saved successfully.", zone: data });
    }

    if (action === "admin-delete-shipping-zone") {
      await requireAdmin(req);
      const code = clean(body.code, 40).toLowerCase();
      if (!code) return json({ error: "Zone code is required." }, 400);
      const { error } = await db.from("shipping_zones").delete().eq("code", code);
      if (error) throw error;
      return json({ ok: true, message: "Shipping zone removed." });
    }

    if (action === "reseller-me") {
      const user = await currentUser(req);
      if (!user) return json({ error: "Unauthorized" }, 401);
      const { data: profile } = await db.from("profiles").select("id,role,full_name,business_name,contact_number,address,is_active,tier,reseller_code,created_at").eq("id", user.id).maybeSingle();
      if (!profile || profile.role !== "reseller" || !profile.is_active) return json({ error: "This reseller account is unavailable." }, 403);
      const { data: balance } = await db.from("reseller_balances").select("balance,monthly_spent,monthly_reset_date,updated_at").eq("reseller_id", user.id).maybeSingle();
      /* Create balance row if missing (fix for resellers created before the tier system) */
      if (!balance) {
        const monthStart = new Date(new Date().getFullYear(), new Date().getMonth(), 1).toISOString().slice(0, 10);
        await db.from("reseller_balances").insert({ reseller_id: user.id, balance: 0, monthly_spent: 0, monthly_reset_date: monthStart });
      }
      const { data: transactions } = await db.from("reseller_balance_transactions").select("transaction_type,amount,description,balance_after,created_at").eq("reseller_id", user.id).order("created_at", { ascending: false }).limit(20);

      /* Tier constants */
      const TIER_QUOTA = { tier1: 6000, tier2: 20000, tier3: 30000 };
      const TIER_NAMES = { tier1: "AERA Member", tier2: "AERA Partner", tier3: "AERA Stockist" };
      const tier = profile.tier || null;
      const monthlyQuota = tier ? TIER_QUOTA[tier] : null;
      const tierName = tier ? TIER_NAMES[tier] : null;

      /* Days until next 1st of month */
      const now = new Date();
      const nextReset = new Date(now.getFullYear(), now.getMonth() + 1, 1);
      const daysUntilReset = Math.ceil((nextReset - now) / (1000 * 60 * 60 * 24));

      /* Auto-reset balance back to tier quota every 1st of month */
      const resetDate = balance?.monthly_reset_date ? new Date(balance.monthly_reset_date) : null;
      const currentMonthStart = new Date(now.getFullYear(), now.getMonth(), 1);
      if (resetDate && resetDate < currentMonthStart) {
        const resetQuota = monthlyQuota || Number(balance?.balance || 0);
        await db.from("reseller_balances").update({
          balance: resetQuota,
          monthly_spent: 0,
          monthly_reset_date: currentMonthStart.toISOString().slice(0, 10),
          updated_at: new Date().toISOString()
        }).eq("reseller_id", user.id);
        /* Log the reset as a credit transaction */
        await db.from("reseller_balance_transactions").insert({
          reseller_id: user.id,
          transaction_type: "credit",
          amount: resetQuota,
          description: `Monthly quota reset — ${currentMonthStart.toLocaleString("en-PH", { month: "long", year: "numeric" })}`,
          balance_after: resetQuota
        });
        if (balance) { balance.balance = resetQuota; balance.monthly_spent = 0; }
      }

      const remaining = Number(balance?.balance || 0);
      const monthlySpent = monthlyQuota ? Math.max(0, monthlyQuota - remaining) : Number(balance?.monthly_spent || 0);

      return json({
        profile,
        email: user.email,
        balance: remaining,
        monthlySpent,
        monthlyQuota,
        tierName,
        daysUntilReset,
        transactions: transactions || []
      });
    }

    if (action === "admin-update-order-status") {
      const admin = await requireAdmin(req);
      const status = clean(body.status, 30);
      if (!orderStatuses.has(status)) return json({ error: "Invalid order status." }, 400);
      const { data: order, error } = await db.from("orders").update({ status, status_updated_at: new Date().toISOString() }).eq("id", clean(body.orderId, 80)).select("id,order_number,customer_email").single();
      if (error) throw error;
      await db.from("order_status_history").insert({ order_id: order.id, status, note: clean(body.note, 500), changed_by: admin.id });
      return json({ ok: true });
    }

    if (action === "admin-delete-order") {
      await requireAdmin(req);
      const { error } = await db.from("orders").delete().eq("id", clean(body.orderId, 80));
      if (error) throw error;
      return json({ ok: true });
    }

    if (action === "admin-list-resellers") {
      await requireAdmin(req);
      const { data, error } = await db.from("profiles").select("id,full_name,business_name,contact_number,address,is_active,tier,reseller_code,temp_password,created_at,reseller_balances(balance,monthly_spent,monthly_reset_date,updated_at)").eq("role", "reseller").order("created_at", { ascending: false });
      if (error) throw error;
      // Enrich with email from auth.users
      const enriched = await Promise.all((data || []).map(async (r) => {
        try {
          const { data: u } = await db.auth.admin.getUserById(r.id);
          return { ...r, email: u?.user?.email || '' };
        } catch {
          return { ...r, email: '' };
        }
      }));
      return json({ resellers: enriched });
    }

    if (action === "admin-reset-reseller-password") {
      await requireAdmin(req);
      const id = clean(body.resellerId, 80);
      const newPassword = String(body.newPassword || "");
      if (!id) return json({ error: "Reseller ID is required." }, 400);
      if (newPassword.length < 12) return json({ error: "Password must be at least 12 characters." }, 400);
      const { error } = await db.auth.admin.updateUserById(id, { password: newPassword });
      if (error) throw error;
      // Save to profiles for admin reference
      await db.from("profiles").update({ temp_password: newPassword }).eq("id", id);
      return json({ ok: true, message: "Password updated successfully." });
    }

    if (action === "admin-get-reseller-email") {
      await requireAdmin(req);
      const id = clean(body.resellerId, 80);
      if (!id) return json({ error: "Reseller ID is required." }, 400);
      const { data: u, error } = await db.auth.admin.getUserById(id);
      if (error) throw error;
      return json({ email: u?.user?.email || '' });
    }

    if (action === "admin-create-reseller") {
      await requireAdmin(req);
      const email = clean(body.email, 254).toLowerCase(), password = String(body.password || "");
      if (!emailOk(email) || clean(body.fullName, 120).length < 2 || password.length < 12) {
        return json({ error: "Provide a name, valid email, and a password of at least 12 characters." }, 400);
      }
      const tier = ["tier1", "tier2", "tier3"].includes(body.tier) ? body.tier : null;
      const TIER_PCT = { tier1: 15, tier2: 20, tier3: 30 };

      const { data: created, error: createError } = await db.auth.admin.createUser({ email, password, email_confirm: true });
      if (createError) return json({ error: createError.message }, 400);
      const initialBalance = Math.max(0, Number(body.initialBalance) || 0);

      /* Auto-generate unique reseller code only if tier is set */
      let resellerCode = null;
      if (tier) {
        const nameParts = clean(body.fullName, 120).trim().toUpperCase().split(/\s+/);
        const initials = nameParts.length >= 2
          ? nameParts[0].slice(0, 3) + nameParts[nameParts.length - 1].slice(0, 3)
          : nameParts[0].slice(0, 4);
        resellerCode = `AERA-${initials}-${crypto.randomUUID().replace(/-/g, "").slice(0, 4).toUpperCase()}`;
      }

      const { error: profileError } = await db.from("profiles").insert({
        id: created.user.id,
        role: "reseller",
        full_name: clean(body.fullName, 120),
        business_name: clean(body.businessName, 160),
        contact_number: clean(body.contactNumber, 30),
        address: clean(body.address, 500),
        is_active: body.isActive !== false,
        temp_password: password,
        tier,
        reseller_code: resellerCode
      });
      if (profileError) {
        await db.auth.admin.deleteUser(created.user.id);
        throw profileError;
      }

      /* Insert reseller discount code if tier is set */
      if (tier) {
        await db.from("discount_codes").insert({
          code: resellerCode,
          type: "percentage",
          value: TIER_PCT[tier],
          is_active: true,
          source: "reseller",
          reseller_id: created.user.id,
          once_per_email: false,
          max_uses: 0,
          min_order: 0,
          description: `Reseller code for ${clean(body.fullName, 120)} (${tier})`
        });
      }

      const TIER_QUOTA = { tier1: 6000, tier2: 20000, tier3: 30000 };

      /* Balance starts at tier quota — this IS the monthly consumption target */
      const tierQuota = tier ? TIER_QUOTA[tier] : Math.max(0, Number(body.initialBalance) || 0);
      const monthStart = new Date(new Date().getFullYear(), new Date().getMonth(), 1).toISOString().slice(0, 10);

      await db.from("reseller_balances").insert({
        reseller_id: created.user.id,
        balance: tierQuota,
        monthly_spent: 0,
        monthly_reset_date: monthStart
      });
      if (tierQuota) {
        await db.from("reseller_balance_transactions").insert({
          reseller_id: created.user.id,
          transaction_type: "credit",
          amount: tierQuota,
          description: `Monthly quota loaded — ${tier || "custom"} (${new Date().toLocaleString("en-PH", { month: "long", year: "numeric" })})`,
          balance_after: tierQuota
        });
      }
      return json({ id: created.user.id, resellerCode }, 201);
    }

    if (action === "admin-update-reseller") {
      await requireAdmin(req);
      const id = clean(body.resellerId, 80);
      const tier = ["tier1", "tier2", "tier3"].includes(body.tier) ? body.tier : null;
      const isActive = body.isActive !== false;
      const TIER_PCT = { tier1: 15, tier2: 20, tier3: 30 };
      const payload = {
        full_name: clean(body.fullName, 120),
        business_name: clean(body.businessName, 160),
        contact_number: clean(body.contactNumber, 30),
        address: clean(body.address, 500),
        is_active: isActive,
        tier
      };
      const { error } = await db.from("profiles").update(payload).eq("id", id).eq("role", "reseller");
      if (error) throw error;

      /* Sync discount code: upsert if tier set, deactivate if no tier or reseller inactive */
      if (tier && isActive) {
        /* Check if reseller already has a code */
        const { data: existingProfile } = await db.from("profiles").select("reseller_code").eq("id", id).maybeSingle();
        let resellerCode = existingProfile?.reseller_code;

        if (!resellerCode) {
          /* Generate a new code for existing resellers that don't have one yet */
          const nameParts = clean(body.fullName, 120).trim().toUpperCase().split(/\s+/);
          const initials = nameParts.length >= 2
            ? nameParts[0].slice(0, 3) + nameParts[nameParts.length - 1].slice(0, 3)
            : nameParts[0].slice(0, 4);
          resellerCode = `AERA-${initials}-${crypto.randomUUID().replace(/-/g, "").slice(0, 4).toUpperCase()}`;
          /* Save code to profile */
          await db.from("profiles").update({ reseller_code: resellerCode }).eq("id", id);
          /* Insert new discount_codes row */
          await db.from("discount_codes").insert({
            code: resellerCode,
            type: "percentage",
            value: TIER_PCT[tier],
            is_active: true,
            source: "reseller",
            reseller_id: id,
            once_per_email: false,
            max_uses: 0,
            min_order: 0,
            description: `Reseller code for ${clean(body.fullName, 120)} (${tier})`
          });
        } else {
          /* Update existing discount code */
          await db.from("discount_codes")
            .update({ value: TIER_PCT[tier], is_active: true, description: `Reseller code for ${clean(body.fullName, 120)} (${tier})` })
            .eq("reseller_id", id)
            .eq("source", "reseller");
        }
        /* Initialize balance to tier quota if zero (existing resellers getting tier assigned) */
        const TIER_QUOTA_MAP = { tier1: 6000, tier2: 20000, tier3: 30000 };
        const tierQuota = TIER_QUOTA_MAP[tier];
        const { data: existingBal } = await db.from("reseller_balances").select("balance,monthly_spent").eq("reseller_id", id).maybeSingle();
        if (existingBal && Number(existingBal.balance) === 0 && Number(existingBal.monthly_spent || 0) === 0) {
          const monthStart = new Date(new Date().getFullYear(), new Date().getMonth(), 1).toISOString().slice(0, 10);
          await db.from("reseller_balances").update({
            balance: tierQuota,
            monthly_spent: 0,
            monthly_reset_date: monthStart,
            updated_at: new Date().toISOString()
          }).eq("reseller_id", id);
          await db.from("reseller_balance_transactions").insert({
            reseller_id: id,
            transaction_type: "credit",
            amount: tierQuota,
            description: `Monthly quota loaded — ${tier} (${new Date().toLocaleString("en-PH", { month: "long", year: "numeric" })})`,
            balance_after: tierQuota
          });
        }
        return json({ ok: true, resellerCode });
      } else {
        /* No tier or inactive — deactivate their discount code */
        await db.from("discount_codes")
          .update({ is_active: false })
          .eq("reseller_id", id)
          .eq("source", "reseller");
        return json({ ok: true });
      }
    }

    if (action === "admin-adjust-balance") {
      const admin = await requireAdmin(req);
      const id = clean(body.resellerId, 80), amount = Number(body.amount), type = clean(body.transactionType, 20);
      if (!Number.isFinite(amount) || amount <= 0 || !["credit", "debit", "adjustment"].includes(type)) {
        return json({ error: "Enter a valid positive balance amount." }, 400);
      }
      const { data: current, error: balanceError } = await db.from("reseller_balances").select("balance").eq("reseller_id", id).single();
      if (balanceError) throw balanceError;
      const next = type === "debit" ? Number(current.balance) - amount : Number(current.balance) + amount;
      if (next < 0) return json({ error: "This debit would make the balance negative." }, 400);
      const { error: updateError } = await db.from("reseller_balances").update({ balance: next, updated_at: new Date().toISOString() }).eq("reseller_id", id);
      if (updateError) throw updateError;
      await db.from("reseller_balance_transactions").insert({ reseller_id: id, transaction_type: type, amount, description: clean(body.description, 300), balance_after: next, created_by: admin.id });
      return json({ balance: next });
    }

    if (action === "admin-list-subscribers") {
      await requireAdmin(req);
      const { data: subscribers, error } = await db.from("newsletter_subscribers").select("id, email, status, created_at").order("created_at", { ascending: false });
      if (error) throw error;
      return json({ subscribers: subscribers || [], count: (subscribers || []).length });
    }

    if (action === "admin-add-subscriber") {
      await requireAdmin(req);
      const email = clean(body.email, 254).toLowerCase();
      if (!emailOk(email)) return json({ error: "Valid email address required." }, 400);
      const { data, error } = await db.from("newsletter_subscribers").upsert({ email, status: "subscribed", updated_at: new Date().toISOString() }, { onConflict: "email" }).select().single();
      if (error) throw error;
      return json({ ok: true, subscriber: data });
    }

    if (action === "admin-delete-subscriber") {
      await requireAdmin(req);
      const email = clean(body.email, 254).toLowerCase();
      if (!email) return json({ error: "Subscriber email required." }, 400);
      const { error } = await db.from("newsletter_subscribers").delete().eq("email", email);
      if (error) throw error;
      return json({ ok: true, message: "Subscriber removed." });
    }

    if (action === "admin-send-newsletter") {
      const user = await requireAdmin(req);
      const subject = clean(body.subject, 180);
      const preheader = clean(body.preheader, 200);
      const title = clean(body.title, 200);
      const message = clean(body.message, 20000);
      const imageUrl = clean(body.imageUrl, 1000);
      const imageCaption = clean(body.imageCaption, 200);
      const ctaLabel = clean(body.ctaLabel, 80);
      const ctaUrl = clean(body.ctaUrl, 500);
      const testEmail = clean(body.testEmail, 254).toLowerCase();

      if (!subject || !message) return json({ error: "Subject and announcement message are required." }, 400);

      const htmlContent = renderNewsletterEmail({
        subject,
        preheader,
        title: title || subject,
        message,
        imageUrl,
        imageCaption,
        ctaLabel,
        ctaUrl,
        unsubscribeEmail: testEmail || "subscriber@aera.com"
      });

      if (testEmail) {
        if (!emailOk(testEmail)) return json({ error: "Invalid test email address." }, 400);
        await sendBrevo({
          sender: sender(),
          to: [{ email: testEmail }],
          subject: `[PREVIEW] ${subject}`,
          htmlContent
        });
        return json({ ok: true, message: `Preview sent to ${testEmail}.` });
      }

      const { data: subs, error: subsError } = await db.from("newsletter_subscribers").select("email").eq("status", "subscribed");
      if (subsError) throw subsError;
      if (!subs || !subs.length) return json({ error: "No active subscribers found in database." }, 400);

      // ── SEGMENT FILTERING ──
      const segment = clean(body.segment || "all", 40);
      let targetEmails = subs.map(s => s.email).filter(emailOk);

      if (segment === "new_7days") {
        // Subscribers who joined in the last 7 days
        const cutoff = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
        const { data: newSubs } = await db.from("newsletter_subscribers")
          .select("email").eq("status", "subscribed").gte("created_at", cutoff);
        const newEmails = new Set((newSubs || []).map(s => s.email));
        targetEmails = targetEmails.filter(e => newEmails.has(e));
      } else if (segment === "metro_manila") {
        // Customers who have placed an order with MM delivery area
        const { data: mmOrders } = await db.from("orders")
          .select("customer_email")
          .or("province.eq.mm,province.ilike.%metro%manila%,city.ilike.%quezon%,city.ilike.%makati%,city.ilike.%manila%,city.ilike.%pasig%,city.ilike.%taguig%,city.ilike.%marikina%");
        const mmEmails = new Set((mmOrders || []).map(o => o.customer_email?.toLowerCase()).filter(Boolean));
        targetEmails = targetEmails.filter(e => mmEmails.has(e.toLowerCase()));
      } else if (segment === "customers") {
        // Any subscriber who has placed at least one order
        const { data: orderers } = await db.from("orders").select("customer_email");
        const ordererEmails = new Set((orderers || []).map(o => o.customer_email?.toLowerCase()).filter(Boolean));
        targetEmails = targetEmails.filter(e => ordererEmails.has(e.toLowerCase()));
      }
      // segment === "all" uses full list (no filter)

      if (!targetEmails.length) return json({ error: `No subscribers found in segment "${segment}".` }, 400);

      let sentCount = 0;
      for (const email of targetEmails) {
        try {
          await sendBrevo({
            sender: sender(),
            to: [{ email }],
            subject,
            htmlContent
          });
          sentCount++;
        } catch (e) {
          console.error(`Failed to send to ${email}:`, e);
        }
      }

      // Log into newsletter_campaigns (optional - skip if table doesn't exist)
      try {
        await db.from("newsletter_campaigns").insert({
          subject,
          preheader,
          title,
          message,
          image_url: imageUrl,
          image_caption: imageCaption,
          cta_label: ctaLabel,
          cta_url: ctaUrl,
          recipients_count: sentCount,
          sent_by: user.id
        });
      } catch (campaignErr) {
        console.error("Log campaign notice:", campaignErr);
      }

      return json({ ok: true, count: sentCount, segment, message: `Newsletter broadcast sent to ${sentCount} subscriber(s)${segment !== "all" ? ` in segment "${segment}"` : ""}.` });
    }

    if (action === "upload-reseller-doc") {
      const tempId = clean(body.tempId, 80).replace(/[^a-zA-Z0-9_-]/g, "") || crypto.randomUUID();
      const docKey = clean(body.docKey, 40);
      const allowedKeys = ["id1_front", "id1_back", "id2_front", "id2_back", "profile_photo", "signature"];
      if (!allowedKeys.includes(docKey)) {
        return json({ error: "Invalid document type." }, 400);
      }
      const dataUrl = String(body.dataUrl || "");
      const match = dataUrl.match(/^data:(image\/(?:jpeg|png|webp)|application\/pdf);base64,([A-Za-z0-9+/=]+)$/);
      if (!match) {
        return json({ error: "Please upload a valid JPG, PNG, WebP, or PDF file." }, 400);
      }
      const contentType = match[1];
      const b64 = match[2];
      const binaryStr = atob(b64);
      if (binaryStr.length > 5 * 1024 * 1024) {
        return json({ error: "File size must be 5 MB or smaller." }, 400);
      }
      const bytes = new Uint8Array(binaryStr.length);
      for (let i = 0; i < binaryStr.length; i++) bytes[i] = binaryStr.charCodeAt(i);
      const ext = contentType === "application/pdf" ? "pdf" : contentType.split("/")[1];
      const path = `${tempId}/${docKey}-${Date.now()}.${ext}`;
      const { error: uploadError } = await db.storage.from("reseller-documents").upload(path, bytes, {
        contentType,
        upsert: true
      });
      if (uploadError) throw uploadError;
      return json({ ok: true, path });
    }

    if (action === "submit-reseller-application") {
      const fullName = clean(body.fullName, 160);
      const mobileNumber = clean(body.mobileNumber, 40);
      const email = clean(body.email, 254).toLowerCase();
      const currentAddress = clean(body.currentAddress, 500);
      const deliveryAddress = clean(body.deliveryAddress, 500);
      const preferredTier = clean(body.preferredTier, 20);
      const initialOrderTiming = clean(body.initialOrderTiming, 80);
      const deliveryExpectation = clean(body.deliveryExpectation, 80);
      const printedName = clean(body.printedName, 160);
      const signatureName = clean(body.signatureName, 160);
      const signedDate = clean(body.signedDate, 40);
      const eSigConsent = body.electronicSignatureConsent === true;
      const consents = (body.consents && typeof body.consents === "object") ? body.consents : {};

      if (fullName.length < 2 || !mobileNumber || !emailOk(email) || !currentAddress || !deliveryAddress) {
        return json({ error: "Please complete all required applicant information in Section A." }, 400);
      }
      if (!["tier1", "tier2", "tier3", "assist"].includes(preferredTier) || !initialOrderTiming) {
        return json({ error: "Please select your preferred reseller tier and initial order timing in Section C." }, 400);
      }
      if (!deliveryExpectation) {
        return json({ error: "Please select how you expect to receive your orders in Section D." }, 400);
      }
      const requiredConsents = ["accurate", "approvalOnly", "termsAgreed", "confirmBeforePay", "idRequirement", "privacyNotice", "idConsent"];
      if (!requiredConsents.every((k) => consents[k] === true)) {
        return json({ error: "Please check all required confirmation and consent boxes in Section E." }, 400);
      }
      if (!printedName || !signatureName || !signedDate || !eSigConsent) {
        return json({ error: "Please complete your printed name, electronic signature, date, and e-signature confirmation." }, 400);
      }

      const idSubmitLater = body.idSubmitLater === true;
      const idDocPaths = (body.idDocPaths && typeof body.idDocPaths === "object") ? body.idDocPaths : {};
      const profilePhotoPath = clean(body.profilePhotoPath, 300) || null;
      if (!idSubmitLater && (!idDocPaths.id1_front || !idDocPaths.id2_front || !profilePhotoPath)) {
        return json({ error: "Please upload both Valid IDs and your 2x2 profile photo, or check the option to submit them separately." }, 400);
      }

      const referenceCode = `AERA-RES-${new Date().getFullYear()}-${crypto.randomUUID().slice(0, 6).toUpperCase()}`;
      const row = {
        reference_code: referenceCode,
        full_name: fullName,
        mobile_number: mobileNumber,
        email,
        current_address: currentAddress,
        delivery_address: deliveryAddress,
        contact_channels: Array.isArray(body.contactChannels) ? body.contactChannels.map((x) => clean(x, 60)).filter(Boolean) : [],
        contact_channel_other: clean(body.contactChannelOther, 120) || null,
        contact_channel_details: clean(body.contactChannelDetails, 300) || null,
        currently_selling: body.currentlySelling === true,
        existing_shop_name: clean(body.existingShopName, 160) || null,
        current_products_sold: clean(body.currentProductsSold, 500) || null,
        selling_channels: Array.isArray(body.sellingChannels) ? body.sellingChannels.map((x) => clean(x, 80)).filter(Boolean) : [],
        selling_channel_other: clean(body.sellingChannelOther, 120) || null,
        applying_for: body.applyingFor === "business" ? "business" : "self",
        registered_business_name: clean(body.registeredBusinessName, 160) || null,
        business_role: clean(body.businessRole, 120) || null,
        business_authorized: body.businessAuthorized === true,
        preferred_tier: preferredTier,
        initial_order_timing: initialOrderTiming,
        preferred_order_date: clean(body.preferredOrderDate, 40) || null,
        interested_products: Array.isArray(body.interestedProducts) ? body.interestedProducts.map((x) => clean(x, 80)).filter(Boolean) : [],
        delivery_expectation: deliveryExpectation,
        assistance_needed: Array.isArray(body.assistanceNeeded) ? body.assistanceNeeded.map((x) => clean(x, 100)).filter(Boolean) : [],
        assistance_other: clean(body.assistanceOther, 200) || null,
        needs_auth_letter: ["yes", "no", "not_sure"].includes(clean(body.needsAuthLetter, 20)) ? clean(body.needsAuthLetter, 20) : "no",
        auth_letter_platform: clean(body.authLetterPlatform, 160) || null,
        additional_notes: clean(body.additionalNotes, 2000) || null,
        id_submit_later: idSubmitLater,
        id_doc_paths: idDocPaths,
        profile_photo_path: profilePhotoPath,
        consents,
        printed_name: printedName,
        signature_name: signatureName,
        signed_date: signedDate,
        electronic_signature_consent: eSigConsent,
        status: "pending"
      };

      const { data: inserted, error: insertError } = await db.from("reseller_applications").insert(row).select("id,reference_code").single();
      if (insertError) throw insertError;

      try {
        await sendBrevo({
          sender: sender(),
          to: [{ email, name: fullName }],
          subject: `AERA Circle Reseller Application Received (${referenceCode})`,
          htmlContent: `<div style="font-family:sans-serif;max-width:560px;margin:auto;color:#384168;line-height:1.6">
            <h2 style="margin-bottom:8px">Thank you for applying to AERA Circle!</h2>
            <p>Hi ${esc(fullName)},</p>
            <p>We have received your reseller application (Reference: <strong>${esc(referenceCode)}</strong>).</p>
            <p>Submitting this form does not guarantee approval yet. Our team will review your details and reach out through your preferred contact channel with next steps before any payment is required.</p>
            ${idSubmitLater ? '<p><strong>Reminder:</strong> Since you opted to submit your 2 valid IDs and 2×2 profile photo separately, please send clear photos via email to <a href="mailto:contactaeraofficial@gmail.com">contactaeraofficial@gmail.com</a> or Facebook Messenger referencing your code above.</p>' : ''}
            <p style="margin-top:20px;font-size:13px;color:#666">Questions? Contact us at contactaeraofficial@gmail.com.</p>
          </div>`
        });
      } catch (mailErr) {
        console.warn("Reseller application confirmation email skipped:", mailErr);
      }

      return json({ ok: true, id: inserted.id, referenceCode: inserted.reference_code }, 201);
    }

    if (action === "admin-list-reseller-applications") {
      await requireAdmin(req);
      const { data, error } = await db.from("reseller_applications").select("*").order("created_at", { ascending: false });
      if (error) throw error;

      const applications = await Promise.all((data || []).map(async (app) => {
        const signedDocs = {};
        const docPaths = (app.id_doc_paths && typeof app.id_doc_paths === "object") ? app.id_doc_paths : {};
        for (const [k, p] of Object.entries(docPaths)) {
          if (typeof p === "string" && p) {
            const { data: s } = await db.storage.from("reseller-documents").createSignedUrl(p, 3600);
            if (s?.signedUrl) signedDocs[k] = s.signedUrl;
          }
        }
        let profilePhotoUrl = null;
        if (typeof app.profile_photo_path === "string" && app.profile_photo_path) {
          const { data: s } = await db.storage.from("reseller-documents").createSignedUrl(app.profile_photo_path, 3600);
          if (s?.signedUrl) profilePhotoUrl = s.signedUrl;
        }
        return { ...app, signedDocs, profilePhotoUrl };
      }));

      return json({ applications });
    }

    if (action === "admin-update-reseller-application") {
      const admin = await requireAdmin(req);
      const id = clean(body.applicationId, 80);
      const status = clean(body.status, 20);
      if (!id || !["pending", "approved", "rejected"].includes(status)) {
        return json({ error: "Invalid application ID or status." }, 400);
      }
      const { error } = await db.from("reseller_applications").update({
        status,
        admin_notes: clean(body.adminNotes, 1000) || null,
        reviewed_by: admin.id,
        reviewed_at: new Date().toISOString()
      }).eq("id", id);
      if (error) throw error;
      return json({ ok: true });
    }

    // ── DISCOUNT CODES ──
    if (action === "validate-discount-code") {
      const code = clean(body.code, 60).toUpperCase().replace(/\s/g, "");
      const email = clean(body.email, 254).toLowerCase();
      const subtotal = Math.max(0, Number(body.subtotal) || 0);
      if (!code) return json({ error: "Enter a discount code." }, 400);

      const { data: row } = await db.from("discount_codes")
        .select("*").eq("code", code).eq("is_active", true).maybeSingle();

      if (!row) return json({ error: "Invalid or expired discount code." }, 400);
      if (row.expires_at && new Date(row.expires_at) < new Date()) return json({ error: "This discount code has expired." }, 400);
      if (row.max_uses > 0 && row.used_count >= row.max_uses) return json({ error: "This discount code has reached its usage limit." }, 400);
      if (row.min_order > 0 && subtotal < row.min_order) return json({ error: `This code requires a minimum order of ₱${Number(row.min_order).toLocaleString("en-PH")}.` }, 400);

      /* Reseller code — skip once_per_email check, allow over-quota */
      const isResellerCode = row.source === "reseller" && row.reseller_id;
      if (!isResellerCode && row.once_per_email && email) {
        const { data: used } = await db.from("discount_code_usage").select("id").eq("code", code).eq("customer_email", email).maybeSingle();
        if (used) return json({ error: "This discount code has already been used with your email address." }, 400);
      }

      const discountAmount = row.type === "fixed"
        ? Math.min(Number(row.value) || 0, subtotal)
        : Math.round(subtotal * ((Number(row.value) || 0) / 100) * 100) / 100;

      /* For reseller codes, return monthly balance info so checkout can show it */
      let resellerInfo = null;
      if (isResellerCode) {
        const TIER_QUOTA = { tier1: 6000, tier2: 20000, tier3: 30000 };
        const TIER_NAMES = { tier1: "AERA Member", tier2: "AERA Partner", tier3: "AERA Stockist" };
        const { data: rProfile } = await db.from("profiles").select("tier,full_name").eq("id", row.reseller_id).maybeSingle();
        const { data: rBalance } = await db.from("reseller_balances").select("monthly_spent,monthly_reset_date").eq("reseller_id", row.reseller_id).maybeSingle();
        const monthlyQuota = rProfile?.tier ? TIER_QUOTA[rProfile.tier] : null;
        const monthlySpent = Number(rBalance?.monthly_spent || 0);
        const remaining = monthlyQuota !== null ? Math.max(0, monthlyQuota - monthlySpent) : null;
        const isOverQuota = monthlyQuota !== null && (monthlySpent + subtotal) > monthlyQuota;
        const tierName = rProfile?.tier ? TIER_NAMES[rProfile.tier] : null;
        resellerInfo = { monthlyQuota, monthlySpent, remaining, isOverQuota, tierName };

        /* Warn buyer if over-quota but still allow — over-quota is permitted per design */
        /* No hard block here, just flag it in the response */
      }

      return json({ valid: true, code: row.code, type: row.type, value: row.value, discountAmount, description: row.description || null, isResellerCode, resellerInfo });
    }

    if (action === "admin-list-discount-codes") {
      await requireAdmin(req);
      const { data, error } = await db.from("discount_codes").select("*").order("created_at", { ascending: false });
      if (error) throw error;
      return json({ codes: data || [] });
    }

    if (action === "admin-get-discount-usage") {
      await requireAdmin(req);
      const code = clean(body.code, 60).toUpperCase();
      if (!code) return json({ error: "Code is required." }, 400);
      const { data, error } = await db.from("discount_code_usage")
        .select("customer_email, order_number, created_at")
        .eq("code", code)
        .order("created_at", { ascending: false });
      if (error) throw error;
      return json({ code, usage: data || [] });
    }

    if (action === "admin-get-discount-received") {
      await requireAdmin(req);
      const code = clean(body.code, 60).toUpperCase();
      if (!code) return json({ error: "Code is required." }, 400);
      const { data, error } = await db.from("newsletter_subscribers")
        .select("email, created_at")
        .eq("welcome_code", code)
        .order("created_at", { ascending: false });
      if (error) throw error;
      return json({ code, received: data || [] });
    }

    if (action === "admin-save-discount-code") {
      await requireAdmin(req);
      const code = clean(body.code, 60).toUpperCase().replace(/\s/g, "");
      if (!code || !/^[A-Z0-9_-]{3,40}$/.test(code)) return json({ error: "Code must be 3–40 characters (letters, numbers, dash, underscore)." }, 400);
      const source = ["newsletter", "affiliate", "manual"].includes(body.source) ? body.source : "manual";
      const isActive = body.isActive !== false;
      const payload = {
        code,
        type: ["percentage", "fixed"].includes(body.type) ? body.type : "percentage",
        value: Math.max(0, Number(body.value) || 0),
        min_order: Math.max(0, Number(body.minOrder) || 0),
        max_uses: Math.max(0, Number(body.maxUses) || 0),
        expires_at: body.expiresAt || null,
        is_active: isActive,
        source,
        once_per_email: body.oncePerEmail === true,
        description: clean(body.description, 200)
      };

      // If creating a NEW active newsletter code, auto-disable all other active newsletter codes
      const isNew = !body.codeId;
      if (isNew && isActive && source === "newsletter") {
        await db.from("discount_codes")
          .update({ is_active: false })
          .eq("source", "newsletter")
          .eq("is_active", true)
          .neq("code", code);
      }

      const query = body.codeId
        ? db.from("discount_codes").update(payload).eq("id", clean(body.codeId, 80))
        : db.from("discount_codes").insert(payload);
      const { data, error } = await query.select("*").single();
      if (error) {
        if (error.code === "23505") return json({ error: "A code with that name already exists." }, 400);
        throw error;
      }
      return json({ ok: true, code: data, autoDisabledOthers: isNew && isActive && source === "newsletter" });
    }

    if (action === "admin-delete-discount-code") {
      await requireAdmin(req);
      const { error } = await db.from("discount_codes").delete().eq("id", clean(body.codeId, 80));
      if (error) throw error;
      return json({ ok: true });
    }

    if (action === "admin-toggle-discount-code") {
      await requireAdmin(req);
      const { data: current } = await db.from("discount_codes").select("is_active").eq("id", clean(body.codeId, 80)).single();
      const { error } = await db.from("discount_codes").update({ is_active: !current?.is_active }).eq("id", clean(body.codeId, 80));
      if (error) throw error;
      return json({ ok: true, is_active: !current?.is_active });
    }

    if (action === "admin-reset-monthly-spent") {
      await requireAdmin(req);
      const id = clean(body.resellerId, 80);
      if (!id) return json({ error: "Reseller ID is required." }, 400);
      /* Get tier quota to restore balance to */
      const TIER_QUOTA = { tier1: 6000, tier2: 20000, tier3: 30000 };
      const { data: prof } = await db.from("profiles").select("tier").eq("id", id).maybeSingle();
      const resetAmount = prof?.tier ? TIER_QUOTA[prof.tier] : 0;
      const currentMonthStart = new Date(new Date().getFullYear(), new Date().getMonth(), 1).toISOString().slice(0, 10);
      const { error } = await db.from("reseller_balances").update({
        balance: resetAmount,
        monthly_spent: 0,
        monthly_reset_date: currentMonthStart,
        updated_at: new Date().toISOString()
      }).eq("reseller_id", id);
      if (error) throw error;
      if (resetAmount) {
        await db.from("reseller_balance_transactions").insert({
          reseller_id: id,
          transaction_type: "credit",
          amount: resetAmount,
          description: `Monthly quota reset — ${new Date().toLocaleString("en-PH", { month: "long", year: "numeric" })}`,
          balance_after: resetAmount
        });
      }
      return json({ ok: true, resetAmount });
    }

    return json({ error: "Unknown action." }, 400);
  } catch (error) {
    console.error(error);
    return json({ error: error instanceof Error ? error.message : "Request failed." }, 500);
  }
});
