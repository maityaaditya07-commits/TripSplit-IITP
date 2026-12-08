import { NextResponse, type NextRequest } from "next/server";
import { isSupabaseConfigured } from "@/lib/config/env";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { sanitizeRedirectPath } from "@/lib/validations/auth";

export async function GET(request: NextRequest) {
  const { searchParams, origin } = request.nextUrl;
  const code = searchParams.get("code");
  const oauthError = searchParams.get("error");
  const oauthErrorDesc = (searchParams.get("error_description") ?? "").toLowerCase();
  const next = sanitizeRedirectPath(searchParams.get("next"), "/dashboard");

  if (!isSupabaseConfigured()) {
    return NextResponse.redirect(`${origin}/login?error=supabase_not_configured`);
  }

  if (oauthError) {
    const codeParam =
      oauthError === "access_denied"
        ? "oauth_cancelled"
        : oauthErrorDesc.includes("not enabled") || oauthErrorDesc.includes("unsupported provider")
          ? "oauth_provider_disabled"
          : "oauth_failed";
    return NextResponse.redirect(`${origin}/login?error=${codeParam}`);
  }

  if (!code) {
    return NextResponse.redirect(`${origin}/login?error=missing_auth_code`);
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.auth.exchangeCodeForSession(code);

  if (error) {
    return NextResponse.redirect(`${origin}/login?error=oauth_exchange_failed`);
  }

  return NextResponse.redirect(`${origin}${next}`);
}
