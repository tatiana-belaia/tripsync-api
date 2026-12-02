# TripSync API

Backend API for TripSync, a travel planning application
with itinerary management and AI-assisted suggestions.

## Tech stack

- Node.js
- TypeScript
- Fastify
- PostgreSQL
- Zod
- Node.js Test Runner

## AI itinerary evaluation

The evaluation suite uses deterministic fixtures to test itinerary suggestion validation and mock provider behavior without making paid AI API calls.

| Evaluation case             | Expected behavior  | Result           |
| --------------------------- | ------------------ | ---------------- |
| Valid itinerary             | Accept             | Pass             |
| Malformed activity position | Reject             | Pass             |
| Missing required date field | Reject             | Pass             |
| Duplicate day numbers       | Currently accepted | Known limitation |
| Unsupported destination     | Reject             | Pass             |
| Smallest valid itinerary    | Accept             | Pass             |

### Known limitations

The current Zod schema validates individual day numbers but does not enforce their uniqueness across an itinerary.

Duplicate day numbers currently pass validation. This limitation is intentionally documented by an evaluation test and should be addressed in a future iteration.

### Running evaluations

```bash
npm test
```
