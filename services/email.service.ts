import { isResendConfigured, isSendGridConfigured, serverEnv } from "@/lib/config/env.server";

function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function parseFromAddress(raw: string): { email: string; name?: string } {
  const match = raw.match(/^(.*)<([^>]+)>$/);
  if (match) {
    const name = match[1]?.trim().replace(/^["']|["']$/g, "");
    const email = match[2]?.trim() || raw.trim();
    return name ? { email, name } : { email };
  }
  return { email: raw.trim() };
}

export interface SendTripInviteEmailResult {
  sent: boolean;
  provider?: "sendgrid" | "resend";
  reason?: "not_configured" | "provider_error";
  errorMessage?: string;
}

/**
 * Sends a single-use trip invitation email via Twilio SendGrid (SENDGRID_API_KEY / TWILIO_SENDGRID_API_KEY)
 * or Resend (RESEND_API_KEY). Invited friends are never added to trip_members until they accept.
 */
export async function sendTripInviteEmail(input: {
  toEmail: string;
  tripName: string;
  inviterName: string;
  inviteUrl: string;
  expiresAt: string;
}): Promise<SendTripInviteEmailResult> {
  const sendGridKey =
    serverEnv.SENDGRID_API_KEY?.trim() || serverEnv.TWILIO_SENDGRID_API_KEY?.trim();
  const resendKey = serverEnv.RESEND_API_KEY?.trim();

  if (!isSendGridConfigured() && !isResendConfigured()) {
    return { sent: false, reason: "not_configured" };
  }

  const expiryDate = new Date(input.expiresAt).toLocaleDateString("en-US", {
    dateStyle: "medium",
  });

  const safeInviter = escapeHtml(input.inviterName);
  const safeTrip = escapeHtml(input.tripName);
  const safeUrl = escapeHtml(input.inviteUrl);
  const safeExpiry = escapeHtml(expiryDate);
  const subject = `${input.inviterName} invited you to "${input.tripName}" on TripSplit`;

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 520px; margin: 0 auto; color: #0f172a; line-height: 1.5;">
      <h2 style="margin-bottom: 8px;">You&apos;re invited to join ${safeTrip}</h2>
      <p style="margin-top: 0; color: #475569;">
        <strong>${safeInviter}</strong> invited you to collaborate on <strong>${safeTrip}</strong> on TripSplit.
      </p>
      <p style="margin: 20px 0;">
        <a href="${safeUrl}" style="display: inline-block; background: #2563eb; color: #ffffff; text-decoration: none; font-weight: 600; padding: 10px 18px; border-radius: 8px;">
          Review &amp; Accept Invitation
        </a>
      </p>
      <p style="font-size: 13px; color: #64748b;">
        You will not be added to the trip until you open the link and accept the invitation.
        This single-use invitation expires on ${safeExpiry}.
      </p>
      <p style="font-size: 12px; color: #94a3b8; word-break: break-all;">
        Direct link: ${safeUrl}
      </p>
    </div>
  `.trim();

  const text = [
    `${input.inviterName} invited you to join "${input.tripName}" on TripSplit.`,
    ``,
    `Open this link to review and accept the invitation:`,
    input.inviteUrl,
    ``,
    `You will not be added to the trip until you accept. This single-use link expires on ${expiryDate}.`,
  ].join("\n");

  if (sendGridKey) {
    const rawFrom =
      serverEnv.SENDGRID_FROM_EMAIL?.trim() || serverEnv.TWILIO_EMAIL_FROM?.trim() || "";
    if (!rawFrom) {
      return {
        sent: false,
        provider: "sendgrid",
        reason: "provider_error",
        errorMessage: "Set SENDGRID_FROM_EMAIL (verified sender email in Twilio SendGrid).",
      };
    }

    const fromObj = parseFromAddress(rawFrom);
    try {
      const res = await fetch("https://api.sendgrid.com/v3/mail/send", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${sendGridKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          personalizations: [{ to: [{ email: input.toEmail }] }],
          from: {
            email: fromObj.email,
            name: fromObj.name || "TripSplit",
          },
          subject,
          content: [
            { type: "text/plain", value: text },
            { type: "text/html", value: html },
          ],
        }),
        signal: AbortSignal.timeout(10_000),
      });

      if (!res.ok) {
        const errBody = (await res.json().catch(() => null)) as {
          errors?: Array<{ message?: string }>;
        } | null;
        return {
          sent: false,
          provider: "sendgrid",
          reason: "provider_error",
          errorMessage:
            errBody?.errors?.[0]?.message || `Twilio SendGrid returned status ${res.status}.`,
        };
      }

      return { sent: true, provider: "sendgrid" };
    } catch (err) {
      return {
        sent: false,
        provider: "sendgrid",
        reason: "provider_error",
        errorMessage:
          err instanceof Error ? err.message : "Failed to reach Twilio SendGrid email API.",
      };
    }
  }

  if (resendKey) {
    const fromEmail = serverEnv.RESEND_FROM_EMAIL?.trim() || "TripSplit <onboarding@resend.dev>";
    try {
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${resendKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from: fromEmail,
          to: [input.toEmail],
          subject,
          html,
          text,
        }),
        signal: AbortSignal.timeout(10_000),
      });

      if (!res.ok) {
        const errBody = (await res.json().catch(() => null)) as { message?: string } | null;
        return {
          sent: false,
          provider: "resend",
          reason: "provider_error",
          errorMessage: errBody?.message || `Resend returned status ${res.status}.`,
        };
      }

      return { sent: true, provider: "resend" };
    } catch (err) {
      return {
        sent: false,
        provider: "resend",
        reason: "provider_error",
        errorMessage: err instanceof Error ? err.message : "Failed to reach Resend email API.",
      };
    }
  }

  return { sent: false, reason: "not_configured" };
}
