"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import {
  type ActionResult,
  requestPasswordResetService,
  requestPhoneOtpService,
  signInWithEmailService,
  signOutService,
  signUpWithEmailService,
  updatePasswordService,
  updateProfileService,
  verifyPhoneOtpService,
} from "@/services/auth.service";

async function getClientRateKey(): Promise<string> {
  const h = await headers();
  const forwarded = h.get("x-forwarded-for")?.split(",")[0]?.trim();
  const realIp = h.get("x-real-ip")?.trim();
  return forwarded || realIp || "local";
}

export async function signInWithEmailAction(input: {
  email: string;
  password: string;
}): Promise<ActionResult> {
  const res = await signInWithEmailService(input);
  if (res.ok) {
    revalidatePath("/", "layout");
  }
  return res;
}

export async function signUpWithEmailAction(input: {
  fullName: string;
  email: string;
  password: string;
  next?: string;
}): Promise<ActionResult<{ needsEmailVerification: boolean }>> {
  const res = await signUpWithEmailService(input);
  if (res.ok && !res.data?.needsEmailVerification) {
    revalidatePath("/", "layout");
  }
  return res;
}

export async function requestPasswordResetAction(input: { email: string }): Promise<ActionResult> {
  return requestPasswordResetService(input);
}

export async function updatePasswordAction(input: {
  password: string;
  confirmPassword: string;
}): Promise<ActionResult> {
  return updatePasswordService(input);
}

export async function requestPhoneOtpAction(input: {
  phone: string;
}): Promise<ActionResult<{ retryAfterSeconds?: number }>> {
  const clientKey = await getClientRateKey();
  return requestPhoneOtpService({ phone: input.phone, clientKey });
}

export async function verifyPhoneOtpAction(input: {
  phone: string;
  token: string;
}): Promise<ActionResult> {
  const clientKey = await getClientRateKey();
  const res = await verifyPhoneOtpService({
    phone: input.phone,
    token: input.token,
    clientKey,
  });
  if (res.ok) {
    revalidatePath("/", "layout");
  }
  return res;
}

export async function updateProfileAction(input: { fullName: string }): Promise<ActionResult> {
  const res = await updateProfileService(input);
  if (res.ok) {
    revalidatePath("/profile");
    revalidatePath("/", "layout");
  }
  return res;
}

export async function signOutAction(): Promise<void> {
  await signOutService();
  revalidatePath("/", "layout");
  redirect("/login");
}
