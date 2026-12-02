# TripSync Itinerary Service — Architecture v1

**Status:** Design exercise, not an implemented-system guarantee.  
**Scope:** One itinerary per trip; Next.js frontend, Fastify API, PostgreSQL database, local mock AI suggestion generator, and planned external AI integration.

## Users and assumptions

- The **trip owner** can manage activities. **Anyone with an active sharing link** can view the itinerary, but cannot edit; the owner can disable sharing.
- An itinerary is organized by day; activities have a title, optional time, location, notes, and a **position** within the day.
- Expected: **100,000 registered users**, **10,000 daily active users**, and **5 trips per registered user on average**. No hard trip limit.
- Real-time collaboration and offline editing are out of scope. Changes auto-save while online; only acknowledged saves are guaranteed to persist.

## Functional requirements

1. **Manage itinerary:** Create, read, update, delete, and reorder activities organized by day.
2. **Auto-save:** Persist successfully saved edits and show saving/error status to the owner.
3. **Read-only sharing:** Enable/disable a shareable link; enforce owner-only editing on the backend.

## Non-functional requirements

1. **Read latency:** Target p95 itinerary load within **1 second** under agreed load.
2. **Save latency:** Target p95 acknowledged save within **2 seconds** under agreed load.
3. **Availability:** Aim for **99.9% monthly uptime**; maintain data integrity for accepted writes.

## Capacity estimate (assumptions, not measurements)

- 10,000 daily active users × **5 reads/day** = **50,000 reads/day** ≈ **0.58 average read RPS**.
- 10,000 daily active users × **10 writes/day** = **100,000 writes/day** ≈ **1.16 average write RPS**.
- Traffic is uneven: actual **peak RPS is unknown** and needs testing. These are assumed backend request counts, not page views or individual keystrokes.

## API sketch

| Action                  | Proposed endpoint                                      | Body / response                                                                                                                |
| ----------------------- | ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------ |
| Read trip and itinerary | `GET /trips/:id` (implemented)                         | `200` with `{ id, title, days: [{ dayNumber, activities: [{ id, title, position }] }] }`                                       |
| Create activity         | `POST /api/activities`                                 | `{ trip_id, title, date, time?, location?, notes? }`; server may assign next `position`                                        |
| Edit activity           | `PATCH /api/activities/:activityId`                    | Only changed fields, e.g. `{ "title": "Tokyo Tower at sunset" }`                                                               |
| Delete activity         | `DELETE /api/activities/:activityId`                   | Delete the selected activity                                                                                                   |
| Reorder within a day    | `PATCH /api/itineraries/:itineraryId/activities/order` | `{ "date": "2027-10-10", "activities": [{ "id": 3, "position": 1 }, { "id": 1, "position": 2 }, { "id": 2, "position": 3 }] }` |

**API-ID decision pending implementation:** The implemented read endpoint uses the trip ID (`GET /trips/:id`). Activities are linked to trips through `itinerary_items.trip_id`.

Future activity endpoints should use a consistent trip-based identifier convention.

**Errors and security:** Missing resource → `404` with `{ "code": "ITINERARY_NOT_FOUND", "message": "Itinerary not found" }`. Invalid or missing authentication on private endpoints → `401`; an authenticated user attempting a forbidden edit → `403` (or deliberately `404` to avoid exposing private resource existence). Sharing links should use unguessable tokens and only permit reads. Validate that every activity belongs to the target trip/day.

**API convention:** Standardize the `/api` route prefix
before implementation.

**Implemented in Fastify:**

| Method | Endpoint                    | Description                     |
| ------ | --------------------------- | ------------------------------- |
| GET    | `/health`                   | Health check                    |
| GET    | `/trips`                    | List trips                      |
| GET    | `/trips/:id`                | Trip with nested itinerary days |
| POST   | `/trips`                    | Create trip                     |
| PATCH  | `/trips/:id`                | Update trip title               |
| POST   | `/ai/itinerary-suggestions` | Mock AI generation              |

**Planned functionality:**

- Create, update, delete, and reorder activities.
- Read-only sharing and authorization.
- Auto-save of itinerary changes.
- Integration with an external AI provider.
- Runtime validation of real AI-generated output.

The implemented API currently uses `/trips` rather
than `/api/trips`.

The planned activity endpoints should follow a
consistent naming convention before implementation.

### Trip Details and AI Suggestion Requests

The following endpoints are implemented in Fastify. The AI suggestion endpoint currently uses a local mock generator rather than an external AI provider.

#### GET /trips/:id

**Request flow:**

1. Next.js sends the trip ID to Fastify.
2. Fastify validates the trip ID format. Authentication and authorization checks are planned.
3. Fastify queries PostgreSQL for the trip.
4. PostgreSQL returns the trip data.
5. Fastify responds with JSON.

**Successful response (200):**

```json
{
	"id": "550e8400-e29b-41d4-a716-446655440000",
	"title": "Japan 2027",
	"days": [
		{
			"dayNumber": 1,
			"activities": [
				{
					"id": "a2470489-8f18-44fa-997c-d2b2147d9768",
					"title": "Visit Museum",
					"position": 1
				}
			]
		}
	]
}
```

**Error responses:**

- 400: Invalid UUID format.
- 404: Trip does not exist.
- 500: Unexpected server/database failure.

404 response:

```json
{
	"message": "Trip not found"
}
```

#### POST /ai/itinerary-suggestions

**Request body:**

```json
{
	"destination": "Rome"
}
```

**Current implementation (mock):**

1. Next.js sends the destination to Fastify.
2. Fastify validates the request body using JSON Schema.
3. Fastify calls `getMockItinerarySuggestion()`.
4. The mock generator returns structured suggestions.
5. Fastify responds with status 200 and JSON.

**Current error cases:**

- 400: Missing or invalid destination.
- 400: Unsupported destination.
- 500: Unexpected internal server error.

**Planned external AI integration:**

1. Fastify validates the request body.
2. Fastify calls the external AI provider.
3. The provider returns generated suggestions.
4. Fastify validates the output using Zod.
5. Fastify returns validated JSON.

**Additional planned failure cases:**

- 502: Invalid upstream AI response.
- 503: AI provider unavailable.
- 504: AI provider timeout.

AI suggestions are not automatically persisted
to PostgreSQL.

## High-level design and read/write data flow

```mermaid
flowchart LR
    A["Next.js / TanStack Query"] <-->|HTTP| B["Fastify API"]
    B <-->|SQL| C[("PostgreSQL")]
    B --> D["Mock AI Generator"]
    B -.->|"Future HTTPS integration"| E["External AI Provider"]
```

- **Current read flow:** Fastify validates the trip ID, queries PostgreSQL, and returns activities grouped by day and sorted by position.
- **Planned security:** Fastify will authenticate users and enforce ownership or sharing permissions before returning private trip data.
- **Write/reorder:** Owner sends edits → Fastify verifies ownership, validates dates/positions and item membership → PostgreSQL applies all related position updates in **one transaction** → Fastify acknowledges success → frontend invalidates/updates its cached itinerary. If one update fails, **roll back all** reorder changes.
- **Data design to verify:** Existing `trips` and `itinerary_items` with foreign key `trip_id`; confirm activity date and position fields, and ownership/sharing fields in the real schema before implementation. An index starting with `trip_id` can help itinerary lookups; assess it using query plans.

## Main tradeoffs and bottlenecks

- **Nested day response:** Easy for day-based UI and reordering, but API must transform database rows; avoid assuming nested JSON means a nested database schema.
- **Client caching:** Reduces duplicate fetches, but edits require invalidation/update to avoid stale views. Shared-link revocation must also be enforced server-side, even if a viewer still has cached content.
- **Single Fastify + PostgreSQL for v1:** Simple to build and operate at assumed average traffic. Monitor API latency, database query time, connection saturation, and browser rendering before adding cache servers, replicas, or load balancers.
- **Reorder transaction:** Protects data consistency but may require coordination for concurrent owner edits; version checks or conflict handling can be added if needed.
- **Testing:** First measure where latency occurs, then load-test representative read/write mixes in a safe environment (including peak bursts), rather than treating 1,000 concurrent requests as a proven requirement.

## Tradeoff review and failure scenarios (November 17 exercise)

### Two tradeoffs

1. **Nested-by-day response vs. flat activity array (daily itinerary UI).** Nested JSON matches the day-by-day React view, so the frontend does less grouping. The cost is deeper object traversal and more complex immutable updates; a flat array is simpler for generic activity manipulation but requires grouping by date for the daily view. Decision: Keep the nested-by-day GET response for v1.
2. **Nested vs. flat response (trip-wide search).** With a flat array already loaded in the browser, filtering all activities is straightforward. With nested JSON, the client must traverse each day or flatten the activities first. Tradeoff nuance: This concerns client-side searching over a fetched response; backend search can query flat relational activity rows directly, regardless of how the GET response is shaped. Decision: Keep nested GET for the current day-based UI and introduce a dedicated search endpoint only if product needs warrant it.

**Ordering justification:** Give each activity a stable id and an explicit position scoped to its day. Array indexes describe the current array layout, but are not persistent database ordering keys: a deletion, insertion, or new response can shift indexes. Sort by position when reading; validate a complete reorder payload and save all affected positions atomically. If v1 requires consecutive positions, renumber after deletion within a transaction.

### Two API failure scenarios

1. **Missing itinerary:** GET /api/itineraries/:itineraryId for a well-formed nonexistent ID returns 404 Not Found with { "code": "ITINERARY_NOT_FOUND", "message": "Itinerary not found" }. Use a resource-specific error code so the UI can distinguish missing itineraries from other errors.
2. **Database failure halfway through reorder:** PATCH /api/itineraries/:itineraryId/activities/order applies the changes in a database transaction. If an update fails unexpectedly, ROLLBACK all affected position changes and return 500 Internal Server Error, for example { "code": "REORDER_FAILED", "message": "Could not save activity order" }. The frontend should show an error and revert or refetch any optimistic ordering. Do not leave a partially saved order.

## Request Flow and Scalability

### Assumptions

- Initial load: 10,000 daily active users (DAU).
- Growth scenario: 100,000 DAU.
- Each active user generates approximately 5 reads and 10 writes per day.
- At 100,000 DAU, estimated average traffic is about 5.8 read RPS and 11.6 write RPS.
- Actual peak traffic may be substantially higher.

### Request/Data Flow

**Target-state request flow:** This diagram includes
planned authorization checks that are not yet implemented
in Fastify.

```mermaid
flowchart TD
    A[Browser / Next.js] --> B{TanStack Query cache}
    B -->|Fresh data| A
    B -->|Fetch needed| C[Fastify API]
    C --> D[Authorization check]
    D -->|Allowed| E[(PostgreSQL)]
    D -->|Denied| F[403 / 404 response]
    E -->|Itinerary records| C
    C -->|Nested-by-day JSON| B
```

For reads, the frontend checks its cache first. If data
must be fetched, Fastify authorizes the request and
retrieves the itinerary from PostgreSQL.

After a successful write, the frontend invalidates
the relevant itinerary query to refresh cached data.

### Potential Bottlenecks

**1. Fastify API server**

Problem: Increased concurrent traffic can overload a
single API instance, increasing response latency.

Investigation:

- Monitor API response time, CPU and memory usage.
- Test concurrent requests with a load-testing tool.
- Determine whether API processing or database
  waiting time is responsible for latency.

**2. PostgreSQL database**

Problem: Slow queries, missing indexes or connection
contention can increase response times as traffic grows.

Investigation:

- Measure database query execution times.
- Examine query plans and relevant indexes.
- Monitor database connections and resource usage.

### Architectural Tradeoffs

**Tradeoff 1: Query optimization vs. read replicas**

Decision: Investigate slow queries and optimize indexes
before introducing database read replicas.

Advantages:

- Lower initial infrastructure complexity and cost.
- Potential improvements without adding another server.

Disadvantages:

- Indexes require storage and increase write overhead.
- One database may eventually become a scaling limit.

**Tradeoff 2: Longer caching vs. frequent refetching**

Decision: Use TanStack Query caching and invalidate
relevant queries after successful edits.

Advantages:

- Faster repeat views.
- Fewer unnecessary API and database requests.

Disadvantages:

- Users may temporarily see stale data.
- Invalidation and refetch behavior require careful
  design, especially for shared itineraries.

### Identified Weakness: Single API Server

**Weakness:** A single Fastify instance may become overloaded
as concurrent requests increase. It is also a single
point of failure.

**User impact:** Slower itinerary loading, longer loading
indicators, and potentially failed requests.

**Investigation:** Measure API latency, CPU, memory, and
database query times. Perform controlled load testing.

**Potential improvement:** Increase server resources
(vertical scaling) or introduce multiple Fastify instances
with a load balancer (horizontal scaling), if measurements
justify it.

**Current decision:** Keep the simple architecture for v1.
Optimize and scale based on measured performance.

## AI Integration and Caching Review — November 25, 2026

### Caching Decision

**Proposed caching strategy:**

Configure TanStack Query with an initial 30-second `staleTime` for trip details. Invalidate relevant queries after successful mutations.

The configuration should be verified against the actual Next.js implementation.

Benefits:

- Fewer repeated requests from the same client.
- Faster rendering of recently fetched data.

Risks:

- Users may temporarily see stale data.
- Separate clients maintain independent caches.
- Initial requests from many users still reach Fastify.

Mitigation:
Invalidate relevant queries after successful edits.
Consider additional freshness mechanisms if shared
itineraries require more immediate updates.

### Architecture Weaknesses

1. **Stale client cache:** Data might be outdated after
   changes from another session. Explore refetching
   and cache invalidation strategies.

2. **Single Fastify instance:** Increased traffic or
   server failure can affect availability and latency.
   Measure server performance before introducing
   horizontal scaling.

### New AI Dependency

The external AI provider introduces additional latency
and potential failures.

Fastify should validate inputs and outputs, enforce
request timeouts, and handle upstream failures.

Keep AI generation separate from database persistence.

## Activity Creation and Concurrent Ordering — December 2, 2026

### Create Activity API (Proposed)

POST /api/trips/:id/activities

Request body:

```json
{
	"title": "Visit Tokyo Tower",
	"dayNumber": 2
}
```

The backend assigns the activity's position automatically.

Successful response: 201 Created

```json
{
	"id": "550e8400-e29b-41d4-a716-446655440000",
	"title": "Visit Tokyo Tower",
	"dayNumber": 2,
	"position": 3
}
```

Possible errors:

- 400: Invalid trip UUID or request body.
- 404: Trip does not exist.
- 403: User cannot modify the trip (planned authorization).
- 500: Unexpected database or server failure.

### Request and Data Flow

```mermaid
flowchart TD
    A["Next.js: Add activity"] --> B["Fastify: POST activity"]
    B --> C{"Validate request"}
    C -->|Invalid| D["400 Bad Request"]
    C -->|Valid| E["PostgreSQL: Begin transaction"]
    E --> F{"Lock trip row"}
    F -->|Trip missing| G["Rollback + 404"]
    F -->|Trip exists| H["Calculate MAX(position) + 1"]
    H --> I["INSERT new activity"]
    I -->|Error| J["Rollback + 500"]
    I -->|Success| K["COMMIT"]
    K --> L["201 Created + activity JSON"]
    L --> M["Invalidate TanStack Query"]
    M --> N["GET /trips/:id"]
    N --> O["Render updated itinerary"]
```

The database operation must be atomic. If an
unexpected database failure occurs, roll back
the transaction without saving partial changes.

### Ordering Decision

**Chosen approach: MAX(position) + 1 with
transaction and locking.**

New activities are appended to the end of the
selected day. Position numbering starts at 0.

**Benefits:**

- Backend controls position assignment.
- Prevents duplicate positions when locking
  is applied consistently.
- Simple frontend behavior.

**Costs:**

- Database transactions and locking add complexity.
- Concurrent requests for the same trip may wait.
- Parent-trip locking serializes activity creation
  even when requests target different days.

### Alternatives Considered

**1. MAX(position) + 1 without locking**

Advantage: Simple implementation.

Disadvantage: Concurrent requests can calculate
the same position.

**2. Explicit position supplied by frontend**

Advantage: Supports inserting activities at an
arbitrary position.

Disadvantage: Existing activities may need to
be shifted, increasing database writes.

### Race Condition and Mitigation

**Failure scenario:**

Two requests simultaneously calculate the
next available position as 3.

Both attempt to insert an activity at position 3.

**Mitigation:**

- Use a transaction with a lock on the parent trip.
- Calculate the next position only after acquiring
  the lock.
- Use the same transaction for the INSERT.
- Add a unique constraint on
  (trip_id, day_number, position).
- Handle unexpected insert failures with rollback.

All activity-creation paths must follow the same
locking convention. The unique constraint provides
an additional data-integrity safeguard.

### Read-After-Write

After the successful 201 response, the frontend
invalidates the relevant TanStack Query cache.

The active trip query can then refetch the itinerary
from GET /trips/:id, including the newly added
activity.

The mutation result can also be used for an
immediate UI update, but the persisted database
state remains the source of truth.
