import { test, before, after } from "node:test";
import assert from "node:assert/strict";

import { buildApp } from "./app";
import { db } from "./db";
import { Pool } from "pg";
import { ItinerarySuggestionSchema } from "./ai/itinerary-suggestion.schema";

let app: Awaited<ReturnType<typeof buildApp>>;

before(async () => {
	app = await buildApp(db);
});

// Runs after all tests in this file
after(async () => {
	await app.close();
	await db.end();
});

test("GET /api/trips returns trips from the database", async () => {
	const expectedTrips = [
		{
			id: "4dea395d-6748-4a53-926d-bb87564ac5e5",
			title: "Japan 2027",
		},
	];

	let queryCalled = false;

	const db = {
		query: async () => {
			queryCalled = true;

			return { rows: expectedTrips };
		},
	} as unknown as Pool;

	const app = await buildApp(db);

	try {
		const response = await app.inject({
			method: "GET",
			url: "/api/trips",
		});

		assert.equal(response.statusCode, 200);
		assert.deepEqual(response.json(), expectedTrips);
		assert.equal(queryCalled, true);
	} finally {
		await app.close();
	}
});

test("GET /api/trips/:id returns 400 for invalid UUID", async () => {
	const response = await app.inject({
		method: "GET",
		url: "/api/trips/not-a-uuid",
	});

	assert.equal(response.statusCode, 400);
});

test("GET /api/trips/:id returns 404 for missing trip", async () => {
	const response = await app.inject({
		method: "GET",
		url: "/api/trips/550e8400-e29b-41d4-a716-446655440000",
	});

	assert.equal(response.statusCode, 404);
	assert.deepEqual(response.json(), {
		message: "Trip not found",
	});
});

test("GET /api/trips/:id returns 200", async () => {
	const result = await db.query<{ id: string }>(
		"INSERT INTO trips (title) VALUES ($1) RETURNING id",
		["My test trip"],
	);

	const tripId = result.rows[0].id;

	if (!tripId) {
		throw new Error("Failed to create test trip");
	}

	try {
		const response = await app.inject({
			method: "GET",
			url: `/api/trips/${tripId}`,
		});

		assert.equal(response.statusCode, 200);
		assert.deepEqual(response.json(), {
			id: tripId,
			title: "My test trip",
			days: [],
		});
	} finally {
		await db.query("DELETE FROM trips WHERE id = $1", [tripId]);
	}
});

test("POST /api/trips returns 201 for valid data", async () => {
	const response = await app.inject({
		method: "POST",
		url: "/api/trips",
		payload: {
			title: "Italy 2027",
		},
	});

	const createdTrip = response.json();

	try {
		assert.equal(response.statusCode, 201);
		assert.equal(createdTrip.title, "Italy 2027");
		assert.equal(typeof createdTrip.id, "string");
	} finally {
		if (createdTrip.id) {
			await db.query("DELETE FROM trips WHERE id = $1", [createdTrip.id]);
		}
	}
});

test("POST /api/trips returns 400 for empty title", async () => {
	const response = await app.inject({
		method: "POST",
		url: "/api/trips",
		payload: {
			title: "",
		},
	});

	assert.equal(response.statusCode, 400);
});

test("PATCH /api/trips/:id returns 200 for valid update", async () => {
	const result = await db.query<{ id: string }>(
		"INSERT INTO trips (title) VALUES ($1) RETURNING id",
		["Japan 2027"],
	);

	const tripId = result.rows[0].id;

	try {
		const response = await app.inject({
			method: "PATCH",
			url: `/api/trips/${tripId}`,
			payload: {
				title: "Japan 2028",
			},
		});

		const updatedTrip = response.json();

		assert.equal(response.statusCode, 200);
		assert.equal(updatedTrip.title, "Japan 2028");
		assert.equal(updatedTrip.id, tripId);
	} finally {
		await db.query("DELETE FROM trips WHERE id = $1", [tripId]);
	}
});

test("PATCH /api/trips/:id returns 404 for missing trip", async () => {
	const response = await app.inject({
		method: "PATCH",
		url: "/api/trips/550e8400-e29b-41d4-a716-446655440000",
		payload: {
			title: "Japan 2028",
		},
	});

	assert.equal(response.statusCode, 404);
	assert.deepEqual(response.json(), {
		message: "Trip not found",
	});
});

test("PATCH /api/trips/:id returns 400 for empty title", async () => {
	const response = await app.inject({
		method: "PATCH",
		url: "/api/trips/550e8400-e29b-41d4-a716-446655440000",
		payload: {
			title: "",
		},
	});

	assert.equal(response.statusCode, 400);
});

test("POST /api/ai/itinerary-suggestions returns 200 for valid data", async () => {
	const response = await app.inject({
		method: "POST",
		url: "/api/ai/itinerary-suggestions",
		payload: {
			destination: "Rome",
		},
	});

	const responseBody = response.json();

	assert.equal(response.statusCode, 200);
	assert.equal(responseBody.source, "mock");

	const validation = ItinerarySuggestionSchema.safeParse(
		responseBody.suggestion,
	);
	assert.equal(validation.success, true);
});

test("POST /api/ai/itinerary-suggestions returns 400 for unsupported destination", async () => {
	const response = await app.inject({
		method: "POST",
		url: "/api/ai/itinerary-suggestions",
		payload: {
			destination: "Berlin",
		},
	});

	const responseBody = response.json();

	assert.equal(response.statusCode, 400);
	assert.equal(responseBody.message, "Destination is not supported");
});

test("POST /api/ai/itinerary-suggestions returns 400 for empty destination", async () => {
	const response = await app.inject({
		method: "POST",
		url: "/api/ai/itinerary-suggestions",
		payload: {
			destination: "",
		},
	});

	const responseBody = response.json();

	assert.equal(response.statusCode, 400);
	assert.equal(responseBody.error, "Bad Request");
});

test("GET /api/trips/:id groups activities by day and position", async () => {
	const result = await db.query<{ id: string }>(
		"INSERT INTO trips (title) VALUES ($1) RETURNING id",
		["Japan 2027"],
	);

	const tripId = result.rows[0].id;

	try {
		await db.query(
			"INSERT INTO itinerary_items (trip_id, title, position, day_number) VALUES($1, $2, $3, $4), ($5, $6, $7, $8), ($9, $10, $11, $12)",
			[
				tripId,
				"Visit Kyoto",
				0,
				2,
				tripId,
				"Visit Tokyo",
				1,
				1,
				tripId,
				"Visit Shibuya",
				0,
				1,
			],
		);

		const response = await app.inject({
			method: "GET",
			url: `/api/trips/${tripId}`,
		});

		const trip = response.json();
		assert.equal(response.statusCode, 200);
		assert.equal(trip.days.length, 2);

		assert.deepEqual(
			trip.days.map((day: { dayNumber: number }) => day.dayNumber),
			[1, 2],
		);
		assert.deepEqual(
			trip.days[0].activities.map(
				(activity: { title: string }) => activity.title,
			),
			["Visit Shibuya", "Visit Tokyo"],
		);
		assert.deepEqual(
			trip.days[1].activities.map(
				(activity: { title: string }) => activity.title,
			),
			["Visit Kyoto"],
		);
	} finally {
		await db.query("DELETE FROM itinerary_items WHERE trip_id = $1", [tripId]);

		await db.query("DELETE FROM trips WHERE id = $1", [tripId]);
	}
});

test("generates OpenAPI documentation", async () => {
	await app.ready();

	const spec = app.swagger();

	assert.equal(spec.info.title, "TripSync API");
	assert.ok(spec.paths?.["/api/trips"]);
});

test("POST /api/trips/:id/activities returns 201 for valid data", async () => {
	const expectedActivity = {
		id: "b9a9e2b1-e450-407b-be43-3a4c6577d1fb",
		title: "Visit Senso-ji Temple",
		day_number: 1,
		position: 0,
	};

	const mockDb = {
		query: async () => {
			return { rows: [expectedActivity] };
		},
	} as unknown as Pool;

	const testApp = await buildApp(mockDb);

	try {
		const response = await testApp.inject({
			method: "POST",
			url: "/api/trips/550e8400-e29b-41d4-a716-446655440000/activities",
			payload: {
				title: "Visit Senso-ji Temple",
				dayNumber: 1,
				position: 0,
			},
		});

		const createdActivity = response.json();

		assert.equal(response.statusCode, 201);
		assert.equal(createdActivity.title, "Visit Senso-ji Temple");
		assert.equal(typeof createdActivity.id, "string");
		assert.equal(createdActivity.dayNumber, 1);
		assert.equal(createdActivity.position, 0);
	} finally {
		await testApp.close();
	}
});

test("POST /api/trips/:id/activities returns 404 for missing trip", async () => {
	const mockDb = {
		query: async () => {
			throw { code: "23503" };
		},
	} as unknown as Pool;

	const testApp = await buildApp(mockDb);

	try {
		const response = await testApp.inject({
			method: "POST",
			url: "/api/trips/550e8400-e29b-41d4-a716-446655440000/activities",
			payload: {
				title: "Visit Senso-ji Temple",
				dayNumber: 1,
				position: 0,
			},
		});
		assert.equal(response.statusCode, 404);
		assert.deepEqual(response.json(), { message: "Trip not found" });
	} finally {
		await testApp.close();
	}
});

test("POST /api/trips/:id/activities returns 400 for invalid data", async () => {
	let queryCalled = false;

	const mockDb = {
		query: async () => {
			queryCalled = true;
			return { rows: [] };
		},
	} as unknown as Pool;

	const testApp = await buildApp(mockDb);

	try {
		const response = await testApp.inject({
			method: "POST",
			url: "/api/trips/550e8400-e29b-41d4-a716-446655440000/activities",
			payload: {
				title: "  ",
				dayNumber: 1,
				position: 0,
			},
		});
		assert.equal(response.statusCode, 400);
		assert.equal(queryCalled, false);
	} finally {
		await testApp.close();
	}
});

test("OpenAPI documents POST /api/trips/:id/activities", async () => {
	await app.ready();

	const spec = app.swagger();

	const endpoint = spec.paths?.["/api/trips/{id}/activities"];

	assert.ok(endpoint);
	assert.ok(endpoint.post);
	assert.ok(endpoint.post.responses[201]);
	assert.ok(endpoint.post.responses[400]);
	assert.ok(endpoint.post.responses[404]);
});

test("POST /api/trips/:id/activities trims title before INSERT", async () => {
	const tripId = "550e8400-e29b-41d4-a716-446655440000";
	let queryParams: unknown[] | undefined;

	const mockDb = {
		query: async (_sql: string, params: unknown[]) => {
			queryParams = params;

			return {
				rows: [
					{
						id: "b9a9e2b1-e450-407b-be43-3a4c6577d1fb",
						title: params[1],
						day_number: 1,
						position: 0,
					},
				],
			};
		},
	} as unknown as Pool;

	const testApp = await buildApp(mockDb);

	try {
		const response = await testApp.inject({
			method: "POST",
			url: `/api/trips/${tripId}/activities`,
			payload: {
				title: "  Visit Tokyo  ",
				dayNumber: 1,
				position: 0,
			},
		});

		assert.equal(response.statusCode, 201);

		assert.ok(queryParams);
		assert.equal(queryParams[1], "Visit Tokyo");

		assert.equal(response.json().title, "Visit Tokyo");
	} finally {
		await testApp.close();
	}
});
