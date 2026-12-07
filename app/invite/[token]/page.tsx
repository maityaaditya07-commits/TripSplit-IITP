import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ArrowLeft } from "lucide-react";
import { InviteAcceptanceCard } from "@/components/members/invite-acceptance-card";
import { BrandLogo } from "@/components/shared/brand-logo";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { getAuthenticatedUser } from "@/lib/auth/authorization";
import { getTripInvitePreviewService } from "@/services/invitations.service";

export const metadata: Metadata = {
  title: "Trip Invitation",
  robots: { index: false, follow: false },
};

async function InviteLoader({ paramsPromise }: { paramsPromise: Promise<{ token: string }> }) {
  const { token } = await paramsPromise;
  const [preview, user] = await Promise.all([
    getTripInvitePreviewService(token),
    getAuthenticatedUser(),
  ]);

  return <InviteAcceptanceCard rawToken={token} preview={preview} authenticated={Boolean(user)} />;
}

export default function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-[var(--background)] px-4 py-10">
      <div className="w-full max-w-md space-y-6">
        <div className="flex items-center justify-between">
          <BrandLogo variant="light" href="/" />
          <Link href="/dashboard">
            <Button variant="ghost" size="sm" className="gap-1.5">
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Workspace</span>
            </Button>
          </Link>
        </div>

        <Suspense fallback={<Skeleton className="h-72 w-full rounded-xl" />}>
          <InviteLoader paramsPromise={params} />
        </Suspense>
      </div>
    </div>
  );
}
