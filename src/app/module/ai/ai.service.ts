import status from 'http-status';
import { envVars } from '../../../config/env';
import AppError from '../../errorHelpers/AppError';
import { SimpleTtlCache } from './ai.cache';
import { generateJsonWithFallback, hasAnyAiProviderKey } from './ai.provider';
import {
  ListingCopyRequest,
  ListingCopyResponse,
  listingCopyResponseSchema,
  ParsedListingFilters,
  sanitizeParsedFilters,
} from './ai.validation';

const SMART_SEARCH_CACHE_TTL_MS = 30 * 60 * 1000; // 30 minutes
const smartSearchCache = new SimpleTtlCache<ParsedListingFilters>(200, SMART_SEARCH_CACHE_TTL_MS);

const SMART_SEARCH_SYSTEM_PROMPT = `You convert natural-language housing search queries (English, Bangla, or Banglish) for DhakaStay (a Dhaka, Bangladesh rental marketplace) into structured JSON filters.

Return ONLY a valid JSON object using ONLY these optional keys (omit any key not clearly implied by the query):
- "type": "ROOM" | "SEAT" | "BASHA" (flat/apartment/basha -> "BASHA", single/shared room -> "ROOM", mess/hostel seat -> "SEAT")
- "area": Dhaka neighborhood name in standard English spelling (e.g. "Mirpur", "Dhanmondi", "Mohammadpur", "Uttara", "Bashundhara", "Gulshan", "Banani", "Farmgate", "Rampura", "Badda", "Khilgaon", "Tejgaon", "Motijheel", "Shahbagh", "Rayer Bazar", "Old Dhaka")
- "city": city name if explicitly stated
- "minPrice": integer BDT monthly rent lower bound
- "maxPrice": integer BDT monthly rent upper bound (e.g. "5000 takar moddhe" or "under 5k" -> 5000)
- "genderPreference": "BOYS" | "GIRLS" | "FAMILY" | "ANYONE" (male/bachelor/chele -> "BOYS", female/meye/girls -> "GIRLS", family -> "FAMILY")
- "hasDiscount": true ONLY if the user explicitly asks for student discount/offer
- "sortBy": "price" | "createdAt" (e.g. cheapest/kom dam -> "price" with sortOrder "asc", newest -> "createdAt" with "desc")
- "sortOrder": "asc" | "desc"
- "search": short keyword string ONLY for extra terms not covered above (e.g. landmark, university, street name, AC, WiFi). Omit if all intent is captured by structured fields.

Rules:
- Never invent values not present in the query.
- Output ONLY raw JSON, no markdown, no explanation.`;

const LISTING_COPY_SYSTEM_PROMPT = `You write accurate, appealing rental listing titles and descriptions for DhakaStay, a housing marketplace in Dhaka, Bangladesh.

Return ONLY a valid JSON object with exactly two keys:
- "title": concise, clear listing title (max 100 characters)
- "description": clean, readable listing description (max 900 characters, plain text, no markdown headings)

STRICT RULES:
- Use ONLY the facts provided in the input JSON.
- NEVER invent amenities, rent prices, room/seat counts, distances, landmarks, discounts, or policies not explicitly present in the input.
- Never include phone numbers, emails, or external links.
- Write in natural English when language is "en", or natural Bangla (বাংলা) when language is "bn".
- Output ONLY raw JSON, no markdown fences, no commentary.`;

const normalizeSearchKey = (query: string): string =>
  query.trim().toLowerCase().replace(/\s+/g, ' ');

// ─── Feature 1: Smart Search ──────────────────────────────────────────────────

export interface ParseSearchResult {
  filters: ParsedListingFilters;
  usedAI: boolean;
}

const parseSearch = async (query: string): Promise<ParseSearchResult> => {
  const fallback: ParseSearchResult = {
    filters: { search: query.trim() },
    usedAI: false,
  };

  if (!envVars.AI_ENABLED || !envVars.AI_SMART_SEARCH_ENABLED || !hasAnyAiProviderKey()) {
    return fallback;
  }

  const cacheKey = normalizeSearchKey(query);
  const cached = smartSearchCache.get(cacheKey);
  if (cached) {
    return { filters: cached, usedAI: true };
  }

  try {
    const { rawJson } = await generateJsonWithFallback({
      systemPrompt: SMART_SEARCH_SYSTEM_PROMPT,
      userPrompt: `User query: ${JSON.stringify(query.trim())}`,
      maxOutputTokens: 256,
      temperature: 0.1,
    });

    const sanitized = sanitizeParsedFilters(rawJson);

    // If the LLM returned nothing usable, fall back to plain text search
    if (Object.keys(sanitized).length === 0) {
      return fallback;
    }

    smartSearchCache.set(cacheKey, sanitized);
    return { filters: sanitized, usedAI: true };
  } catch (err) {
    console.warn(
      '[AI] Smart search failed, using fallback:',
      err instanceof Error ? err.message : 'unknown error',
    );
    return fallback;
  }
};

// ─── Feature 2: Owner Listing Copy Generator ──────────────────────────────────

const generateListingCopy = async (
  input: ListingCopyRequest,
): Promise<ListingCopyResponse> => {
  if (!envVars.AI_ENABLED || !envVars.AI_LISTING_COPY_ENABLED) {
    throw new AppError(
      status.SERVICE_UNAVAILABLE,
      'AI listing copy generator is currently disabled.',
    );
  }

  if (!hasAnyAiProviderKey()) {
    throw new AppError(
      status.SERVICE_UNAVAILABLE,
      'AI service is not configured. Please try again later.',
    );
  }

  // Only pass strictly validated public listing fields (zero PII)
  const publicFacts: Record<string, unknown> = {
    type: input.type,
    area: input.area,
    language: input.language,
    tone: input.tone || 'friendly',
  };

  if (input.address) publicFacts.address = input.address;
  if (input.nearbyType && input.nearbyName) {
    publicFacts.nearbyLandmark = { type: input.nearbyType, name: input.nearbyName };
  }
  if (input.price !== undefined) publicFacts.monthlyRentBDT = input.price;
  if (input.totalRooms !== undefined && input.totalRooms > 0) publicFacts.totalRooms = input.totalRooms;
  if (input.totalSeats !== undefined && input.totalSeats > 0) publicFacts.totalSeats = input.totalSeats;
  if (input.amenities && input.amenities.length > 0) publicFacts.amenities = input.amenities;
  if (input.gasType && input.gasType !== 'NOT_AVAILABLE') publicFacts.gasType = input.gasType;
  if (input.genderPreference) publicFacts.genderPreference = input.genderPreference;
  if (input.advanceOption) publicFacts.advanceOption = input.advanceOption;
  if (input.allowHalfMonthlyPay) publicFacts.allowHalfMonthlyPay = true;
  if (input.studentDiscountPercent && input.studentDiscountPercent > 0) {
    publicFacts.studentDiscountPercent = input.studentDiscountPercent;
  }

  try {
    const { rawJson } = await generateJsonWithFallback({
      systemPrompt: LISTING_COPY_SYSTEM_PROMPT,
      userPrompt: `Generate a title and description using ONLY these listing details:\n${JSON.stringify(publicFacts)}`,
      maxOutputTokens: 512,
      temperature: 0.4,
    });

    const parsed = listingCopyResponseSchema.safeParse(rawJson);
    if (!parsed.success) {
      throw new Error('LLM output failed schema validation');
    }

    return parsed.data;
  } catch (err) {
    console.warn(
      '[AI] Listing copy generation failed:',
      err instanceof Error ? err.message : 'unknown error',
    );
    throw new AppError(
      status.SERVICE_UNAVAILABLE,
      'AI service is temporarily unavailable. Please try again later.',
    );
  }
};

export const AiService = {
  parseSearch,
  generateListingCopy,
};
