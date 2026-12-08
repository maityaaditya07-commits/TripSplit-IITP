import { z } from "zod";

if (typeof window !== "undefined") {
  throw new Error("lib/config/env.server.ts must never be imported in client code.");
}

const serverEnvSchema = z.object({
  SUPABASE_SERVICE_ROLE_KEY: z.string().trim().optional().or(z.literal("")),
  GEMINI_API_KEY: z.string().trim().optional().or(z.literal("")),
  SENDGRID_API_KEY: z.string().trim().optional().or(z.literal("")),
  SENDGRID_FROM_EMAIL: z.string().trim().optional().or(z.literal("")),
  TWILIO_SENDGRID_API_KEY: z.string().trim().optional().or(z.literal("")),
  TWILIO_EMAIL_FROM: z.string().trim().optional().or(z.literal("")),
  RESEND_API_KEY: z.string().trim().optional().or(z.literal("")),
  RESEND_FROM_EMAIL: z.string().trim().optional().or(z.literal("")),
});

export type ServerEnv = z.infer<typeof serverEnvSchema>;

function parseServerEnv(): ServerEnv {
  const parsed = serverEnvSchema.safeParse({
    SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_SERVICE_ROLE_KEY || undefined,
    GEMINI_API_KEY: process.env.GEMINI_API_KEY || undefined,
    SENDGRID_API_KEY: process.env.SENDGRID_API_KEY || undefined,
    SENDGRID_FROM_EMAIL: process.env.SENDGRID_FROM_EMAIL || undefined,
    TWILIO_SENDGRID_API_KEY: process.env.TWILIO_SENDGRID_API_KEY || undefined,
    TWILIO_EMAIL_FROM: process.env.TWILIO_EMAIL_FROM || undefined,
    RESEND_API_KEY: process.env.RESEND_API_KEY || undefined,
    RESEND_FROM_EMAIL: process.env.RESEND_FROM_EMAIL || undefined,
  });

  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
      .join("; ");
    throw new Error(`Invalid server environment configuration: ${details}`);
  }
  return parsed.data;
}

export const serverEnv = parseServerEnv();

export function isServiceRoleConfigured(): boolean {
  return Boolean(serverEnv.SUPABASE_SERVICE_ROLE_KEY);
}

export function requireServiceRoleKey(): string {
  if (!serverEnv.SUPABASE_SERVICE_ROLE_KEY) {
    throw new Error(
      "SUPABASE_SERVICE_ROLE_KEY is not configured. Set it in .env.local for server-only administrative operations."
    );
  }
  return serverEnv.SUPABASE_SERVICE_ROLE_KEY;
}

export function isGeminiConfigured(): boolean {
  return Boolean(serverEnv.GEMINI_API_KEY);
}

export function isSendGridConfigured(): boolean {
  return Boolean(serverEnv.SENDGRID_API_KEY || serverEnv.TWILIO_SENDGRID_API_KEY);
}

export function isResendConfigured(): boolean {
  return Boolean(serverEnv.RESEND_API_KEY);
}

export function isEmailConfigured(): boolean {
  return isSendGridConfigured() || isResendConfigured();
}
