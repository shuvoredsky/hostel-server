import { z } from 'zod';

const LISTING_TYPES = ['ROOM', 'SEAT', 'BASHA'] as const;
const GENDER_PREFERENCES = ['BOYS', 'GIRLS', 'FAMILY', 'ANYONE'] as const;
const AMENITIES = [
  'WIFI',
  'FILTERED_WATER',
  'AC',
  'LIFT',
  'SECURITY_24_7',
  'CCTV',
  'PARKING',
] as const;
const GAS_TYPES = ['CYLINDER', 'SUPPLY', 'NOT_AVAILABLE'] as const;
const NEARBY_TYPES = ['UNIVERSITY', 'METRO_STATION', 'BUS_STOP'] as const;
const ADVANCE_OPTIONS = ['NO_ADVANCE', 'ONE_MONTH', 'TWO_MONTH'] as const;

// ─── Feature 1: Smart Search ──────────────────────────────────────────────────

export const parseSearchRequestSchema = z.object({
  query: z.string().trim().min(1, 'Search query is required').max(300, 'Query must be at most 300 characters'),
});

export type ParseSearchRequest = z.infer<typeof parseSearchRequestSchema>;

const filterFieldSchemas = {
  type: z.enum(LISTING_TYPES),
  area: z.string().trim().min(1).max(80),
  city: z.string().trim().min(1).max(50),
  minPrice: z.coerce.number().int().min(0).max(500000),
  maxPrice: z.coerce.number().int().min(100).max(500000),
  genderPreference: z.enum(GENDER_PREFERENCES),
  hasDiscount: z.boolean(),
  sortBy: z.enum(['price', 'createdAt']),
  sortOrder: z.enum(['asc', 'desc']),
  search: z.string().trim().min(1).max(120),
};

export interface ParsedListingFilters {
  type?: (typeof LISTING_TYPES)[number];
  area?: string;
  city?: string;
  minPrice?: number;
  maxPrice?: number;
  genderPreference?: (typeof GENDER_PREFERENCES)[number];
  hasDiscount?: boolean;
  sortBy?: 'price' | 'createdAt';
  sortOrder?: 'asc' | 'desc';
  search?: string;
}

/**
 * Validates each allowed filter field individually and silently drops unknown
 * or invalid fields so one malformed LLM field never breaks the whole search.
 */
export const sanitizeParsedFilters = (raw: unknown): ParsedListingFilters => {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {};
  }

  const obj = raw as Record<string, unknown>;
  const out: ParsedListingFilters = {};

  const typeRes = filterFieldSchemas.type.safeParse(
    typeof obj.type === 'string' ? obj.type.toUpperCase() : obj.type,
  );
  if (typeRes.success) out.type = typeRes.data;

  const areaRes = filterFieldSchemas.area.safeParse(obj.area);
  if (areaRes.success) out.area = areaRes.data;

  const cityRes = filterFieldSchemas.city.safeParse(obj.city);
  if (cityRes.success) out.city = cityRes.data;

  const minRes = filterFieldSchemas.minPrice.safeParse(obj.minPrice);
  if (minRes.success && minRes.data > 0) out.minPrice = minRes.data;

  const maxRes = filterFieldSchemas.maxPrice.safeParse(obj.maxPrice);
  if (maxRes.success) out.maxPrice = maxRes.data;

  if (out.minPrice !== undefined && out.maxPrice !== undefined && out.minPrice > out.maxPrice) {
    delete out.minPrice;
    delete out.maxPrice;
  }

  const genderRes = filterFieldSchemas.genderPreference.safeParse(
    typeof obj.genderPreference === 'string'
      ? obj.genderPreference.toUpperCase()
      : obj.genderPreference,
  );
  if (genderRes.success) out.genderPreference = genderRes.data;

  const discountRes = filterFieldSchemas.hasDiscount.safeParse(obj.hasDiscount);
  if (discountRes.success && discountRes.data) out.hasDiscount = true;

  const sortByRes = filterFieldSchemas.sortBy.safeParse(obj.sortBy);
  if (sortByRes.success) out.sortBy = sortByRes.data;

  const sortOrderRes = filterFieldSchemas.sortOrder.safeParse(obj.sortOrder);
  if (sortOrderRes.success && out.sortBy) out.sortOrder = sortOrderRes.data;

  const searchRes = filterFieldSchemas.search.safeParse(obj.search);
  if (searchRes.success) out.search = searchRes.data;

  return out;
};

// ─── Feature 2: Owner Listing Copy Generator ──────────────────────────────────

export const listingCopyRequestSchema = z.object({
  type: z.enum(LISTING_TYPES),
  area: z.string().trim().min(1, 'Area is required').max(80),
  address: z.string().trim().max(160).optional(),
  nearbyType: z.enum(NEARBY_TYPES).optional(),
  nearbyName: z.string().trim().max(100).optional(),
  price: z.coerce.number().positive().max(500000).optional(),
  totalRooms: z.coerce.number().int().min(0).max(50).optional(),
  totalSeats: z.coerce.number().int().min(0).max(100).optional(),
  amenities: z.array(z.enum(AMENITIES)).max(7).optional(),
  gasType: z.enum(GAS_TYPES).optional(),
  genderPreference: z.enum(GENDER_PREFERENCES).optional(),
  advanceOption: z.enum(ADVANCE_OPTIONS).optional(),
  allowHalfMonthlyPay: z.boolean().optional(),
  studentDiscountPercent: z.coerce.number().int().min(0).max(50).optional(),
  language: z.enum(['en', 'bn']).default('en'),
  tone: z.enum(['friendly', 'professional', 'concise']).optional(),
});

export type ListingCopyRequest = z.infer<typeof listingCopyRequestSchema>;

export const listingCopyResponseSchema = z.object({
  title: z.string().trim().min(3).max(120),
  description: z.string().trim().min(20).max(1200),
});

export type ListingCopyResponse = z.infer<typeof listingCopyResponseSchema>;
