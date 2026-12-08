import { z } from "zod";
import { requireAuthenticatedUser } from "@/lib/auth/authorization";
import { isGeminiConfigured, serverEnv } from "@/lib/config/env.server";
import { AppError } from "@/lib/errors/db-error";

export const cheapestPlansInputSchema = z.object({
  tripName: z.string().trim().max(120).optional(),
  originName: z.string().trim().min(2, "Enter a starting city or origin.").max(120),
  destinationName: z.string().trim().min(2, "Enter a destination city or region.").max(120),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Start date must be YYYY-MM-DD."),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "End date must be YYYY-MM-DD."),
  baseCurrency: z.string().trim().min(3).max(6).default("INR"),
});

export interface CheapestTransportOption {
  mode: string;
  providerOrRoute: string;
  estimatedPrice: string;
  estimatedAmountNumber: number | null;
  bookingUrl: string;
  tip: string;
}

export interface CheapestStayOption {
  type: string;
  areaOrExample: string;
  estimatedPricePerNight: string;
  estimatedAmountNumber: number | null;
  bookingUrl: string;
  tip: string;
}

export interface GroundedPlanSource {
  title: string;
  url: string;
}

export interface CheapestTripPlansResult {
  summary: string;
  estimatedBudgetPerPerson: string;
  transportOptions: CheapestTransportOption[];
  stayOptions: CheapestStayOption[];
  savingTips: string[];
  sources: GroundedPlanSource[];
  groundedWithSearch: boolean;
}

const geminiJsonSchema = z.object({
  summary: z.string().min(1),
  estimatedBudgetPerPerson: z.string().min(1),
  transportOptions: z
    .array(
      z.object({
        mode: z.string().min(1),
        providerOrRoute: z.string().min(1),
        estimatedPrice: z.string().min(1),
        tip: z.string().default(""),
      })
    )
    .default([]),
  stayOptions: z
    .array(
      z.object({
        type: z.string().min(1),
        areaOrExample: z.string().min(1),
        estimatedPricePerNight: z.string().min(1),
        tip: z.string().default(""),
      })
    )
    .default([]),
  savingTips: z.array(z.string().min(1)).default([]),
});

interface GeminiApiResponse {
  candidates?: Array<{
    content?: {
      parts?: Array<{ text?: string }>;
    };
    groundingMetadata?: {
      groundingChunks?: Array<{
        web?: {
          uri?: string;
          title?: string;
        };
      }>;
    };
  }>;
  error?: {
    message?: string;
  };
}

function parseEstimatedAmount(priceText: string): number | null {
  const match = priceText.replaceAll(",", "").match(/(\d+(?:\.\d{1,2})?)/);
  if (!match) return null;
  const val = Number(match[1]);
  return Number.isFinite(val) && val > 0 ? val : null;
}

function buildTransportBookingUrl(params: {
  mode: string;
  providerOrRoute: string;
  originName: string;
  destinationName: string;
  startDate: string;
}): string {
  const modeLower = params.mode.toLowerCase();
  const providerLower = params.providerOrRoute.toLowerCase();

  if (providerLower.includes("goibibo")) {
    if (modeLower.includes("train") || modeLower.includes("rail")) {
      return "https://www.goibibo.com/trains/";
    }
    if (modeLower.includes("bus")) {
      return "https://www.goibibo.com/bus/";
    }
    return "https://www.goibibo.com/flights/";
  }

  if (providerLower.includes("makemytrip") || providerLower.includes("mmt")) {
    if (modeLower.includes("train") || modeLower.includes("rail")) {
      return "https://www.makemytrip.com/railways/";
    }
    if (modeLower.includes("bus")) {
      return "https://www.makemytrip.com/bus-tickets/";
    }
    return "https://www.makemytrip.com/flights/";
  }

  if (providerLower.includes("indigo")) {
    return "https://www.goindigo.in/";
  }
  if (providerLower.includes("air india")) {
    return "https://www.airindia.com/";
  }
  if (providerLower.includes("akasa")) {
    return "https://www.akasaair.com/";
  }
  if (providerLower.includes("spicejet")) {
    return "https://www.spicejet.com/";
  }
  if (providerLower.includes("skyscanner")) {
    return "https://www.skyscanner.co.in/transport/flights/";
  }

  if (modeLower.includes("flight") || modeLower.includes("air")) {
    return "https://www.makemytrip.com/flights/";
  }
  if (modeLower.includes("bus") || providerLower.includes("redbus")) {
    return "https://www.redbus.in/";
  }
  if (
    modeLower.includes("train") ||
    modeLower.includes("rail") ||
    providerLower.includes("irctc")
  ) {
    return "https://www.irctc.co.in/nget/train-search";
  }

  return "https://www.goibibo.com/";
}

function buildStayBookingUrl(params: {
  type: string;
  areaOrExample: string;
  destinationName: string;
  startDate: string;
  endDate: string;
}): string {
  const combined = `${params.type} ${params.areaOrExample}`.toLowerCase();
  if (combined.includes("zostel")) {
    return "https://www.zostel.com/";
  }
  if (combined.includes("hostelworld")) {
    return "https://www.hostelworld.com/";
  }
  if (combined.includes("goibibo")) {
    return "https://www.goibibo.com/hotels/";
  }
  if (combined.includes("makemytrip") || combined.includes("mmt")) {
    return "https://www.makemytrip.com/hotels/";
  }
  if (combined.includes("oyo")) {
    return "https://www.oyorooms.com/";
  }

  const query = `${params.areaOrExample}, ${params.destinationName}`;
  return `https://www.booking.com/searchresults.html?ss=${encodeURIComponent(query)}&checkin=${encodeURIComponent(params.startDate)}&checkout=${encodeURIComponent(params.endDate)}`;
}

function extractJsonObject(rawText: string): string {
  const fenced = rawText.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = (fenced?.[1] ?? rawText).trim();
  const start = candidate.indexOf("{");
  const end = candidate.lastIndexOf("}");
  if (start !== -1 && end > start) {
    return candidate.slice(start, end + 1);
  }
  return candidate;
}

async function callGeminiApi(
  apiKey: string,
  model: string,
  prompt: string,
  useSearchGrounding: boolean
): Promise<GeminiApiResponse> {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const generationConfig: Record<string, unknown> = {
    temperature: 0.3,
    maxOutputTokens: 1400,
  };
  if (!useSearchGrounding) {
    generationConfig.responseMimeType = "application/json";
  }

  const body: Record<string, unknown> = {
    contents: [{ parts: [{ text: prompt }] }],
    generationConfig,
  };

  if (useSearchGrounding) {
    body.tools = [{ google_search: {} }];
  }

  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(20_000),
  });

  const payload = (await res.json()) as GeminiApiResponse;
  if (!res.ok) {
    throw new Error(payload.error?.message || `Gemini API returned status ${res.status}.`);
  }
  return payload;
}

export async function findCheapestTripPlansService(
  input: z.input<typeof cheapestPlansInputSchema>
): Promise<CheapestTripPlansResult> {
  await requireAuthenticatedUser();
  const parsed = cheapestPlansInputSchema.parse(input);

  if (!isGeminiConfigured() || !serverEnv.GEMINI_API_KEY) {
    throw new AppError(
      "CONFIG_MISSING",
      "Gemini is not configured yet. Add GEMINI_API_KEY in .env.local or Vercel Environment Variables to fetch cheapest plans online.",
      503
    );
  }

  const prompt = [
    `Suggest realistic budget travel plans for this trip using real booking platforms (MakeMyTrip, Goibibo, IRCTC, RedBus, Skyscanner, Booking.com, Zostel, Hostelworld, or official airline/hotel websites — never generic search engines):`,
    `- Trip: ${parsed.tripName || `${parsed.originName} to ${parsed.destinationName}`}`,
    `- Origin: ${parsed.originName}`,
    `- Destination: ${parsed.destinationName}`,
    `- Dates: ${parsed.startDate} to ${parsed.endDate}`,
    `- Preferred currency: ${parsed.baseCurrency}`,
    ``,
    `Return ONLY valid JSON (no markdown commentary outside JSON) matching this exact structure:`,
    `{`,
    `  "summary": "1-2 sentence overview noting these are estimated fares to verify live on Goibibo/MakeMyTrip/IRCTC/Booking.com",`,
    `  "estimatedBudgetPerPerson": "realistic range in ${parsed.baseCurrency} (excluding food)",`,
    `  "transportOptions": [`,
    `    { "mode": "Train / Bus / Flight", "providerOrRoute": "specific platform or carrier e.g. IndiGo via MakeMyTrip / IRCTC Sleeper / RedBus AC / Goibibo", "estimatedPrice": "realistic fare range in ${parsed.baseCurrency}", "tip": "booking tip mentioning the platform" }`,
    `  ],`,
    `  "stayOptions": [`,
    `    { "type": "Hostel / Budget Hotel / Homestay", "areaOrExample": "neighborhood + platform/chain e.g. Zostel / Goibibo / MakeMyTrip / Booking.com", "estimatedPricePerNight": "realistic per-night range in ${parsed.baseCurrency}", "tip": "booking tip" }`,
    `  ],`,
    `  "savingTips": ["short practical tip 1", "short practical tip 2", "short practical tip 3"]`,
    `}`,
    `Provide 3 transportOptions, 3 stayOptions, and 3 savingTips. Use realistic, conservative market fares for ${parsed.originName} to ${parsed.destinationName} and name the official platform in providerOrRoute / areaOrExample.`,
  ].join("\n");

  const attempts: Array<{ model: string; useSearchGrounding: boolean }> = [
    { model: "gemini-3.5-flash-lite", useSearchGrounding: true },
    { model: "gemini-3.5-flash-lite", useSearchGrounding: false },
    { model: "gemini-flash-lite-latest", useSearchGrounding: false },
    { model: "gemini-3.1-flash-lite", useSearchGrounding: false },
  ];

  let response: GeminiApiResponse | null = null;
  let groundedWithSearch = false;
  let lastErrorMessage = "Gemini API request failed.";

  for (const attempt of attempts) {
    try {
      response = await callGeminiApi(
        serverEnv.GEMINI_API_KEY,
        attempt.model,
        prompt,
        attempt.useSearchGrounding
      );
      groundedWithSearch = attempt.useSearchGrounding;
      break;
    } catch (err) {
      lastErrorMessage = err instanceof Error ? err.message : String(err);
    }
  }

  if (!response) {
    throw new AppError("INTERNAL_ERROR", `Gemini error: ${lastErrorMessage}`, 502);
  }

  const rawText = response.candidates?.[0]?.content?.parts?.[0]?.text ?? "";
  if (!rawText.trim()) {
    throw new AppError("INTERNAL_ERROR", "Gemini returned an empty response. Try again.", 502);
  }

  let parsedJson: z.infer<typeof geminiJsonSchema>;
  try {
    const jsonString = extractJsonObject(rawText);
    parsedJson = geminiJsonSchema.parse(JSON.parse(jsonString));
  } catch {
    throw new AppError(
      "INTERNAL_ERROR",
      "Could not parse cheapest plan suggestions from Gemini. Please try again.",
      502
    );
  }

  const rawChunks = response.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
  const seenUrls = new Set<string>();
  const sources: GroundedPlanSource[] = [];
  for (const chunk of rawChunks) {
    const uri = chunk.web?.uri?.trim();
    if (!uri || seenUrls.has(uri)) continue;
    seenUrls.add(uri);
    sources.push({
      title: chunk.web?.title?.trim() || uri,
      url: uri,
    });
    if (sources.length >= 6) break;
  }

  return {
    summary: parsedJson.summary,
    estimatedBudgetPerPerson: parsedJson.estimatedBudgetPerPerson,
    transportOptions: parsedJson.transportOptions.slice(0, 4).map((opt) => ({
      ...opt,
      estimatedAmountNumber: parseEstimatedAmount(opt.estimatedPrice),
      bookingUrl: buildTransportBookingUrl({
        mode: opt.mode,
        providerOrRoute: opt.providerOrRoute,
        originName: parsed.originName,
        destinationName: parsed.destinationName,
        startDate: parsed.startDate,
      }),
    })),
    stayOptions: parsedJson.stayOptions.slice(0, 4).map((stay) => ({
      ...stay,
      estimatedAmountNumber: parseEstimatedAmount(stay.estimatedPricePerNight),
      bookingUrl: buildStayBookingUrl({
        type: stay.type,
        areaOrExample: stay.areaOrExample,
        destinationName: parsed.destinationName,
        startDate: parsed.startDate,
        endDate: parsed.endDate,
      }),
    })),
    savingTips: parsedJson.savingTips.slice(0, 4),
    sources,
    groundedWithSearch: groundedWithSearch && sources.length > 0,
  };
}
