import { NextResponse, type NextRequest } from "next/server";
import { AppError, mapDatabaseError } from "@/lib/errors/db-error";
import { exportTripAnalyticsCsvService } from "@/services/analytics.service";

const PRIVATE_SECURITY_HEADERS: Record<string, string> = {
  "Cache-Control": "private, no-store, no-cache, must-revalidate",
  Pragma: "no-cache",
  Expires: "0",
  "X-Robots-Tag": "noindex, nofollow",
  "X-Content-Type-Options": "nosniff",
};

export async function GET(request: NextRequest, context: { params: Promise<{ tripId: string }> }) {
  try {
    const { tripId } = await context.params;
    const { searchParams } = request.nextUrl;

    const fromDate = searchParams.get("fromDate")?.trim() || undefined;
    const toDate = searchParams.get("toDate")?.trim() || undefined;
    const includeVoided = searchParams.get("includeVoided") === "true";

    const { filename, csvContent } = await exportTripAnalyticsCsvService(tripId, {
      fromDate,
      toDate,
      includeVoided,
      granularity: "daily",
    });

    return new NextResponse(csvContent, {
      status: 200,
      headers: {
        ...PRIVATE_SECURITY_HEADERS,
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${filename}"`,
      },
    });
  } catch (err) {
    const mapped =
      err instanceof AppError
        ? err
        : mapDatabaseError(err, "Unable to export trip analytics report.");

    return NextResponse.json(
      { error: mapped.code, message: mapped.message },
      { status: mapped.status, headers: PRIVATE_SECURITY_HEADERS }
    );
  }
}
