import { isResendConfigured, serverEnv } from "@/lib/config/env.server";

function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export interface SendTripInviteEmailResult {
  sent: boolean;
  reason?: "not_configured" | "provider_error";
  errorMessage?: string;
}

/**
 * Sends a single-use trip invitation email via Resend when RESEND_API_KEY is configured.
 * Invited friends are never added to trip_members until they open the link and accept.
 */
export async function sendTripInviteEmail(input: {
  toEmail: string;
  tripName: string;
  inviterName: string;
  inviteUrl: string;
  expiresAt: string;
}): Promise<SendTripInviteEmailResult> {
  if (!isResendConfigured() || !serverEnv.RESEND_API_KEY) {
    return { sent: false, reason: "not_configured" };
  }

  const fromEmail = serverEnv.RESEND_FROM_EMAIL?.trim() || "TripSplit <onboarding@resend.dev>";
  const expiryDate = new Date(input.expiresAt).toLocaleDateString("en-US", {
    dateStyle: "medium",
  });

  const safeInviter = escapeHtml(input.inviterName);
  const safeTrip = escapeHtml(input.tripName);
  const safeUrl = escapeHtml(input.inviteUrl);
  const safeExpiry = escapeHtml(expiryDate);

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

  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${serverEnv.RESEND_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: fromEmail,
        to: [input.toEmail],
        subject: `${input.inviterName} invited you to "${input.tripName}" on TripSplit`,
        html,
        text,
      }),
      signal: AbortSignal.timeout(10_000),
    });

    if (!res.ok) {
      const errBody = (await res.json().catch(() => null)) as { message?: string } | null;
      return {
        sent: false,
        reason: "provider_error",
        errorMessage: errBody?.message || `Email provider returned status ${res.status}.`,
      };
    }

    return { sent: true };
  } catch (err) {
    return {
      sent: false,
      reason: "provider_error",
      errorMessage: err instanceof Error ? err.message : "Failed to reach email provider.",
    };
  }
}
