import Fastify from "fastify";
import swagger from "@fastify/swagger";
import type { Pool } from "pg";
import { JsonSchemaToTsProvider } from "@fastify/type-provider-json-schema-to-ts";
import {
	getMockItinerarySuggestion,
	UnsupportedDestinationError,
} from "./ai/mock-itinerary-suggestion";
import { maxLength, minLength } from "zod";

type Trip = {
	id: string;
	title: string;
};

type TripActivityRow = {
	trip_id: string;
	trip_title: string;
	activity_id: string | null;
	activity_title: string | null;
	day_number: number | null;
	position: number | null;
};

type Activity = {
	id: string;
	title: string;
	position: number;
};

type ItineraryDay = {
	dayNumber: number;
	activities: Activity[];
};

type TripDetail = Trip & {
	days: ItineraryDay[];
};

const validationErrorResponseSchema = {
	type: "object",
	required: ["statusCode", "code", "error", "message"],
	properties: {
		statusCode: { type: "integer" },
		code: { type: "string" },
		error: { type: "string" },
		message: { type: "string" },
	},
} as const;

const createActivityBodySchema = {
	type: "object",
	properties: {
		title: {
			type: "string",
			minLength: 1,
			maxLength: 120,
			pattern: "\\S",
		},
		dayNumber: {
			type: "integer",
			minimum: 1,
		},
	},
	required: ["title", "dayNumber"],
	additionalProperties: false,
} as const;

const createActivityParamsSchema = {
	type: "object",
	properties: {
		id: {
			type: "string",
			format: "uuid",
		},
	},
	required: ["id"],
	additionalProperties: false,
} as const;

type CreatedActivityRow = {
	id: string;
	title: string;
	day_number: number;
	position: number;
};

const createdActivityResponseSchema = {
	type: "object",
	properties: {
		id: {
			type: "string",
			format: "uuid",
		},
		title: {
			type: "string",
		},
		dayNumber: {
			type: "integer",
			minimum: 1,
		},
		position: {
			type: "integer",
			minimum: 0,
		},
	},
	required: ["id", "title", "dayNumber", "position"],
	additionalProperties: false,
} as const;

const activityNotFoundResponseSchema = {
	type: "object",
	properties: {
		message: {
			type: "string",
		},
	},
	required: ["message"],
	additionalProperties: false,
} as const;

export async function buildApp(db: Pool) {
	const app = Fastify().withTypeProvider<JsonSchemaToTsProvider>();

	await app.register(swagger, {
		openapi: {
			info: {
				title: "TripSync API",
				description: "Backend API for managing trips and itineraries",
				version: "1.0.0",
			},
		},
	});

	app.get("/api/health", async () => {
		return { status: "ok" };
	});

	app.get(
		"/api/trips",
		{
			schema: {
				response: {
					200: {
						type: "array",
						items: {
							type: "object",
							required: ["id", "title"],
							properties: {
								id: { type: "string", format: "uuid" },
								title: { type: "string" },
							},
						},
					},
				},
			},
		},
		async () => {
			const result = await db.query<Trip>(
				"SELECT id, title FROM trips ORDER BY title",
			);

			return result.rows;
		},
	);

	app.get(
		"/api/trips/:id",
		{
			schema: {
				params: {
					type: "object",
					required: ["id"],
					properties: {
						id: { type: "string", format: "uuid" },
					},
				},
				response: {
					200: {
						type: "object",
						required: ["id", "title", "days"],
						properties: {
							id: { type: "string", format: "uuid" },
							title: { type: "string" },
							days: {
								type: "array",
								items: {
									type: "object",
									required: ["dayNumber", "activities"],
									properties: {
										dayNumber: { type: "integer", minimum: 1 },
										activities: {
											type: "array",
											items: {
												type: "object",
												required: ["id", "title", "position"],
												properties: {
													id: { type: "string", format: "uuid" },
													title: { type: "string" },
													position: { type: "integer", minimum: 0 },
												},
											},
										},
									},
								},
							},
						},
					},
					400: validationErrorResponseSchema,
					404: {
						type: "object",
						required: ["message"],
						properties: {
							message: { type: "string" },
						},
					},
				},
			},
		},
		async (request, reply) => {
			const id = request.params.id;

			const result = await db.query<TripActivityRow>(
				`SELECT
    				t.id AS trip_id,
    				t.title AS trip_title,
    				i.id AS activity_id,
    				i.title AS activity_title,
    				i.day_number,
    				i.position
  				FROM trips AS t
  				LEFT JOIN itinerary_items AS i
    				ON t.id = i.trip_id
  				WHERE t.id = $1
  				ORDER BY i.day_number, i.position, i.id`,
				[id],
			);

			if (result.rows.length === 0) {
				return reply.code(404).send({
					message: "Trip not found",
				});
			}
			const firstRow = result.rows[0];

			const trip: TripDetail = {
				id: firstRow.trip_id,
				title: firstRow.trip_title,
				days: [],
			};

			for (const row of result.rows) {
				if (
					row.activity_id === null ||
					row.activity_title === null ||
					row.day_number === null ||
					row.position === null
				) {
					continue;
				}
				const dayNumber = row.day_number;

				let day = trip.days.find((day) => day.dayNumber === dayNumber);

				if (!day) {
					day = {
						dayNumber,
						activities: [],
					};

					trip.days.push(day);
				}

				const activity: Activity = {
					id: row.activity_id,
					title: row.activity_title,
					position: row.position,
				};

				day.activities.push(activity);
			}

			return trip;
		},
	);

	app.post(
		"/api/trips",
		{
			schema: {
				body: {
					type: "object",
					required: ["title"],
					properties: {
						title: {
							type: "string",
							minLength: 1,
							maxLength: 120,
							pattern: "\\S",
						},
					},
				},
				response: {
					201: {
						type: "object",
						required: ["id", "title"],
						properties: {
							id: { type: "string", format: "uuid" },
							title: { type: "string" },
						},
					},
					400: validationErrorResponseSchema,
				},
			},
		},
		async (request, reply) => {
			const title = request.body.title.trim();

			const result = await db.query<Trip>(
				"INSERT INTO trips (title) VALUES ($1) RETURNING id, title",
				[title],
			);

			return reply.code(201).send(result.rows[0]);
		},
	);

	app.patch(
		"/api/trips/:id",
		{
			schema: {
				params: {
					type: "object",
					required: ["id"],
					properties: {
						id: { type: "string", format: "uuid" },
					},
				},
				body: {
					type: "object",
					required: ["title"],
					properties: {
						title: {
							type: "string",
							minLength: 1,
							maxLength: 120,
							pattern: "\\S",
						},
					},
				},
				response: {
					200: {
						type: "object",
						required: ["id", "title"],
						properties: {
							id: { type: "string", format: "uuid" },
							title: { type: "string" },
						},
					},
					400: validationErrorResponseSchema,
					404: {
						type: "object",
						required: ["message"],
						properties: {
							message: { type: "string" },
						},
					},
				},
			},
		},
		async (request, reply) => {
			const id = request.params.id;
			const title = request.body.title.trim();

			const result = await db.query<Trip>(
				"UPDATE trips SET title = $1 WHERE id = $2 RETURNING id, title",
				[title, id],
			);

			if (result.rows.length === 0) {
				return reply.code(404).send({
					message: "Trip not found",
				});
			}

			return reply.code(200).send(result.rows[0]);
		},
	);

	app.post(
		"/api/ai/itinerary-suggestions",
		{
			schema: {
				body: {
					type: "object",
					required: ["destination"],
					properties: {
						destination: {
							type: "string",
							minLength: 1,
							pattern: "\\S",
						},
					},
					additionalProperties: false,
				},

				response: {
					200: {
						type: "object",
						required: ["source", "suggestion"],
						properties: {
							source: {
								type: "string",
								enum: ["mock"],
							},
							suggestion: {
								type: "object",
								required: ["title", "days"],
								additionalProperties: false,
								properties: {
									title: { type: "string", minLength: 1 },
									days: {
										type: "array",
										minItems: 1,
										items: {
											type: "object",
											required: ["dayNumber", "date", "activities"],
											additionalProperties: false,
											properties: {
												dayNumber: {
													type: "integer",
													minimum: 1,
												},
												date: {
													type: "string",
													format: "date",
													nullable: true,
												},
												activities: {
													type: "array",
													minItems: 1,
													items: {
														type: "object",
														required: ["title", "position"],
														additionalProperties: false,
														properties: {
															title: {
																type: "string",
																minLength: 1,
															},
															position: {
																type: "integer",
																minimum: 1,
															},
														},
													},
												},
											},
										},
									},
								},
							},
						},
					},

					400: validationErrorResponseSchema,

					500: {
						type: "object",
						required: ["statusCode", "error", "message"],
						properties: {
							statusCode: { type: "integer", enum: [500] },
							error: { type: "string" },
							message: { type: "string" },
							code: { type: "string" },
						},
					},
				},
			},
		},
		async (request, reply) => {
			const destination = request.body.destination.trim();

			try {
				const result = getMockItinerarySuggestion(destination);

				return reply.code(200).send(result);
			} catch (error) {
				if (error instanceof UnsupportedDestinationError) {
					return reply.code(400).send({
						statusCode: 400,
						code: "UNSUPPORTED_DESTINATION",
						error: "Bad Request",
						message: error.message,
					});
				}

				throw error;
			}
		},
	);

	app.post(
		"/api/trips/:id/activities",
		{
			schema: {
				params: createActivityParamsSchema,
				body: createActivityBodySchema,
				response: {
					201: createdActivityResponseSchema,
					400: validationErrorResponseSchema,
					404: activityNotFoundResponseSchema,
				},
			},
		},
		async (request, reply) => {
			const { id: tripId } = request.params;
			const { title, dayNumber } = request.body;

			const normalizedTitle = title.trim();

			const client = await db.connect();

			try {
				await client.query("BEGIN");

				const tripResult = await client.query(
					"SELECT id FROM trips WHERE id = $1 FOR UPDATE",
					[tripId],
				);

				if (tripResult.rows.length === 0) {
					await client.query("ROLLBACK");

					return reply.code(404).send({
						message: "Trip not found",
					});
				}

				const result = await client.query<CreatedActivityRow>(
					`INSERT INTO itinerary_items (
       					trip_id, title, day_number, position
     				)
     				SELECT 
						$1, 
						$2, 
						$3, 
						COALESCE(MAX(position), -1) + 1
					FROM itinerary_items
					WHERE trip_id = $1
						AND day_number = $3
     				RETURNING id, title, day_number, position`,
					[tripId, normalizedTitle, dayNumber],
				);

				const activity = result.rows[0];

				await client.query("COMMIT");

				return reply.code(201).send({
					id: activity.id,
					title: activity.title,
					dayNumber: activity.day_number,
					position: activity.position,
				});
			} catch (error) {
				await client.query("ROLLBACK");

				if (
					error !== null &&
					typeof error === "object" &&
					"code" in error &&
					error.code === "23503"
				) {
					return reply.code(404).send({
						message: "Trip not found",
					});
				}

				throw error;
			} finally {
				client.release();
			}
		},
	);

	return app;
}
