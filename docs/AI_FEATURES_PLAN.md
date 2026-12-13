# DhakaStay AI Features Plan

## 1. Goal & Principles

Add practical, low-latency AI capabilities to DhakaStay (`my-server` on Render free tier + `dhakastay` on Vercel + Supabase PostgreSQL) under strict engineering guardrails:

- **100% Free**: No paid plans, no credit cards. Only free tiers (Google Gemini API primary, Groq fallback) or zero-cost SQL heuristics. Plain `fetch` REST calls — no heavy LLM SDKs.
- **Additive & Isolated**: All backend AI code lives in `my-server/src/app/module/ai/` mounted at `/api/v1/ai`. Zero changes to Prisma schema, real-time chat (REST + Supabase Realtime), Multer/Cloudinary uploads, auth, bookings, or payments.
- **Graceful Fallback**: Every AI call uses an 8-second timeout (`AbortSignal.timeout(8000)`), automatic provider fallback (`Gemini -> Groq -> non-AI fallback`), and Zod validation on every LLM response.
- **Quota & Memory Safety**: Per-IP and per-user rate limits (`express-rate-limit`), strict input length caps, and a bounded in-memory TTL/LRU cache (max 200 entries) to stay comfortably within Render's 512 MB RAM ceiling.
- **Privacy First**: Never send PII (emails, phone/WhatsApp numbers, student ID URLs, payment IDs, user IDs) to any external LLM. Never expose API keys to the browser.

---

## 2. What Was Built Now (Phase 1)

### Features & Endpoints
1. **Smart Search (`POST /api/v1/ai/parse-search`)**
   - Converts natural-language English, Bangla, or Banglish queries (e.g., *"5000 takar moddhe Mirpur e girls seat"*) into structured listing filter fields (`type`, `area`, `city`, `minPrice`, `maxPrice`, `genderPreference`, `hasDiscount`, `sortBy`, `sortOrder`, `search`).
   - Validates each field individually with Zod and drops unknown/invalid fields.
   - Caches identical normalized queries for 30 minutes (max 200 entries).
   - Always returns HTTP 200 `{ filters, usedAI }` — on any error, timeout, disabled flag, or missing key it falls back to `{ filters: { search: query }, usedAI: false }`.
2. **Owner Listing Copy Generator (`POST /api/v1/ai/listing-copy`)**
   - Protected by `checkAuth(Role.OWNER)` with strict rate limiting (10 req/hour per owner, 30 req/hour per IP).
   - Accepts only public listing form fields (`type`, `area`, `address`, `nearbyType`, `nearbyName`, `price`, `totalRooms`, `totalSeats`, `amenities`, `gasType`, `genderPreference`, `advanceOption`, `allowHalfMonthlyPay`, `studentDiscountPercent`, `language: "en" | "bn"`, optional `tone`).
   - Instructs the LLM never to invent amenities, prices, or facts not present in the input.
   - Frontend shows a preview card and only fills Title/Description when the owner clicks **Use this copy**.

### Files Added / Edited
- **Backend (`my-server`)**:
  - Added `src/app/module/ai/` (`ai.cache.ts`, `ai.provider.ts`, `ai.validation.ts`, `ai.rateLimit.ts`, `ai.service.ts`, `ai.controller.ts`, `ai.route.ts`).
  - Added `.env.example`.
  - Edited `src/config/env.ts` (optional AI env vars), `src/routes/index.ts` (mounted `/ai`), `src/app/module/listing/listing.service.ts` (fixed `genderPreference` + `search` `OR` overwrite bug using `AND: [...]`).
- **Frontend (`dhakastay`)**:
  - Added `src/services/ai.services.ts`, `src/components/modules/Listings/SmartSearchBox.tsx`, `src/components/modules/Owner/AiListingCopyHelper.tsx`, `.env.example`.
  - Edited `src/components/modules/Listings/ListingFilters.tsx`, `src/app/(dashboardLayout)/(ownerDashboardLayout)/owner/create-listing/page.tsx`, `src/types/listing.types.ts`.

### Environment Variables & Feature Flags
- **Backend (`my-server`)**: `AI_ENABLED`, `AI_SMART_SEARCH_ENABLED`, `AI_LISTING_COPY_ENABLED`, `GEMINI_API_KEY`, `GEMINI_MODEL` (default `gemini-3.5-flash-lite`), `GROQ_API_KEY`, `GROQ_MODEL` (default `openai/gpt-oss-120b`).
- **Frontend (`dhakastay`)**: `NEXT_PUBLIC_AI_SMART_SEARCH`, `NEXT_PUBLIC_AI_LISTING_COPY`.

---

## 3. Request Flow Architecture

```mermaid
flowchart LR
    U[Browser / dhakastay] -->|POST /api/v1/ai/*| RL[express-rate-limit<br/>Per-IP + Per-User]
    RL --> Z[Zod Input Validation<br/>+ Feature Flag Check]
    Z --> C{In-Memory TTL/LRU Cache<br/>max 200 entries, 30m}
    C -->|Hit| OK[Validated JSON Response]
    C -->|Miss| G[Primary: Gemini REST<br/>AbortSignal 8s]
    G -->|OK| V[Zod Output Sanitizer]
    G -->|429 / Error / Timeout| Q[Fallback: Groq REST<br/>AbortSignal 8s]
    Q -->|OK| V
    Q -->|429 / Error / Timeout| FB[Non-AI Fallback<br/>Search: raw text / Copy: 503 msg]
    V -->|Valid| CS[Store in Cache] --> OK
    V -->|Invalid| FB
```

---

## 4. Free-Tier Limits Reference

*Date verified: **2026-12-13**. Free-tier quotas and model IDs change frequently — always re-verify in each provider's dashboard before raising traffic limits.*

| Service | Free Tier Limits (No Credit Card) | Notes |
|---|---|---|
| **Google Gemini API** (AI Studio) | Flash / Flash-Lite: ~15–30 RPM, up to 1,500 RPD; `gemini-embedding-001`: ~100 RPM, ~1,000 RPD | Resets midnight PT; per-project quota; Google may use free-tier prompts to improve models (never send PII). |
| **Groq Free Tier** | `openai/gpt-oss-120b`: 30 RPM, 1,000 RPD, 8,000 TPM, 200,000 TPD | Org-level pool; uses `reasoning_effort: "low"` and `max_completion_tokens` for reasoning models; works with `llama-3.1-8b-instant` too. |
| **OpenRouter `:free`** | 20 RPM, **50 RPD** without \$10 lifetime credits | Too low for primary traffic; keep only as optional tertiary fallback. |
| **Supabase Free Tier** | 500 MB PostgreSQL storage, 500 MB RAM Nano compute, `pgvector` included | Projects pause after 7 days of inactivity. |

---

## 5. Long-Term Roadmap (Phased)

### Phase 2: Grounded FAQ & Listing Chatbot (SQL-First RAG)
- **Entry Criteria**: Phase 1 stable for 2+ weeks; rate limiting verified; existing unauthenticated Next.js `src/app/api/chat/route.ts` retired.
- **Scope**: Add `POST /api/v1/ai/assistant` in `my-server` that queries live approved `Listing` rows via SQL + static FAQ/policy snippets (commission, verification, cancellation rules), passes top 5 matches + last 4 turns of history to Gemini/Groq, and returns `{ reply, suggestedListings[] }`. Lazy-load `Chatbot.tsx` behind `NEXT_PUBLIC_ENABLE_AI_CHAT`.

### Phase 3: Similar Listings & SQL Price Hint
- **Entry Criteria**: At least ~50–100 approved listings across multiple Dhaka areas so area/type averages are meaningful (≥5 listings per area bucket).
- **Scope**: Pure PostgreSQL endpoints (0 LLM cost):
  - `GET /api/v1/listings/:id/similar` (weighted scoring by `area`, `type`, `genderPreference`, `price ±25%`, amenity overlap).
  - `GET /api/v1/ai/price-hint` (median/min/max rent by `area` + `type` shown as a hint card in the owner create-listing form).

### Phase 4: Chat Smart Replies & BN↔EN Translation
- **Entry Criteria**: Pre-existing chat bugs fixed (RLS/filtered `postgres_changes`, `TENANT` role support, paginated messages, consolidated `ChatPage`).
- **Scope**: Pull-based `POST /api/v1/ai/chat-assist` (authenticated participants only) offering on-demand quick replies and per-message Bangla/English translation. **Never** invoked inside `POST /api/v1/chat/messages` or Supabase Realtime handlers.

### Phase 5: Optional `pgvector` Semantic Search
- **Entry Criteria**: Catalog exceeds **~1,000+ approved listings** where keyword/filter search misses semantic intent (e.g., *"quiet place near DU library with study desk"*).
- **Scope**: Add a separate `ListingEmbedding` table (768-dim vectors via `gemini-embedding-001`, ~3 KB/listing) updated asynchronously on listing approval/update. Skip HNSW index until >5,000 listings to protect Supabase Nano 500 MB RAM.

---

## 6. Things We Deliberately Will NOT Do

- **Agentic RAG (multi-step tool-calling loops)**: Multiplies LLM calls 3–5× per user message, quickly exhausting free RPD/RPM quotas and risking Render/Vercel request timeouts with no real UX gain over deterministic SQL + single-shot LLM calls.
- **Per-Message LLM Chat Spam/Abuse Filtering**: Synchronous LLM calls on every sent message would add latency to real-time chat and burn free RPM quotas. Use local regex/blocklist + rate limits instead.
- **Local ML Models / Ollama / ONNX on Render**: Render's free tier provides 512 MB RAM and no GPU; running local embeddings or SLMs would OOM-crash the Express process.
- **Automated Upload Image Moderation / Tagging**: Free vision APIs are tightly capped and add 2–5s latency to Cloudinary uploads; DhakaStay already enforces manual admin approval (`ListingStatus.PENDING`).

---

## 7. Operations & Maintenance

- **Instant Kill Switch**:
  - Backend: set `AI_ENABLED=false` (disables all AI endpoints immediately) or toggle `AI_SMART_SEARCH_ENABLED` / `AI_LISTING_COPY_ENABLED` individually.
  - Frontend: set `NEXT_PUBLIC_AI_SMART_SEARCH=false` or `NEXT_PUBLIC_AI_LISTING_COPY=false` and redeploy (UI hides all AI controls).
- **Monitoring Quota Usage**: Watch `[AI] Gemini call failed` warnings in Render logs and monitor daily usage meters in Google AI Studio and Groq Console.
- **Key Rotation**: Generate a new key in AI Studio / Groq Console, update `GEMINI_API_KEY` or `GROQ_API_KEY` in Render environment variables, redeploy, and revoke the old key.
- **Model Deprecation / Free-Tier Changes**: Because models are read from `GEMINI_MODEL` and `GROQ_MODEL`, switching to a newer free model requires only updating the env var in Render — no code change needed.

---

## 8. Known Issues in Existing Code (Intentionally Not Changed Now)

These pre-existing issues were identified during analysis and left untouched to keep this branch strictly additive and zero-risk:

1. **Unfiltered Supabase Realtime Subscription**: `ChatPage.tsx` and `owner/chat/page.tsx` subscribe to `postgres_changes` on `public.Message` without a `conversationId` filter while `/chat/realtime-token` signs an `anon` role JWT; verify strict Supabase RLS policies or filter per conversation.
2. **`TENANT` Role Missing from Chat Routes**: `my-server/src/app/module/chat/chat.route.ts` only permits `STUDENT` and `OWNER`, and `chat.service.ts` routes any non-`STUDENT` role to `ownerId`, blocking `TENANT` users on `/tenant/chat`.
3. **Unpaginated Chat History & Duplicated Chat UI**: `ChatService.getMessages` fetches all messages without `take`/cursor pagination, and `owner/chat/page.tsx` duplicates `ChatPage.tsx`.
4. **Leftover Debug Route**: `POST /test-booking` in `my-server/src/app.ts` should be removed.
5. **Unused `socket.io` Dependency**: Listed in `my-server/package.json` but never imported or attached to the HTTP server.
6. **`deleteListing` Admin Permission Mismatch**: `listing.route.ts` allows `Role.ADMIN` on `DELETE /owner/:id`, but `ListingService.deleteListing` rejects anyone where `listing.ownerId !== user.userId`.
7. **Unauthenticated Legacy `/api/chat` Route**: `dhakastay/src/app/api/chat/route.ts` has no auth, rate limit, or timeout and leaks raw upstream errors; retire it when Phase 2 launches.
