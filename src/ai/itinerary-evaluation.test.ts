import assert from "node:assert/strict";
import test from "node:test";
import { ItinerarySuggestionSchema } from "./itinerary-suggestion.schema";
import {
	duplicateDaysFixture,
	malformedFixture,
	missingFieldFixture,
} from "./itinerary-evaluation.fixtures";
import {
	getMockItinerarySuggestion,
	validateSuggestion,
} from "./mock-itinerary-suggestion";
import { lisbonFixture, romeFixture } from "./itinerary-suggestion.fixtures";

test("rejects an itinerary with invalid activity position", () => {
	const result = ItinerarySuggestionSchema.safeParse(malformedFixture);

	assert.equal(result.success, false);

	if (!result.success) {
		assert.deepEqual(result.error.issues[0].path, [
			"days",
			0,
			"activities",
			0,
			"position",
		]);
		assert.equal(result.error.issues[0].code, "invalid_type");
	}
});

test("rejects an itinerary with a missing date", () => {
	const result = ItinerarySuggestionSchema.safeParse(missingFieldFixture);

	assert.equal(result.success, false);

	if (!result.success) {
		assert.deepEqual(result.error.issues[0].path, ["days", 0, "date"]);
		assert.equal(result.error.issues[0].code, "invalid_type");
	}
});

test("documents that duplicate day numbers currently pass schema validation", () => {
	const result = ItinerarySuggestionSchema.safeParse(duplicateDaysFixture);

	assert.equal(result.success, true);
});

test("rejects an unsupported destination", () => {
	assert.throws(() => getMockItinerarySuggestion("Berlin"), {
		name: "UnsupportedDestinationError",
		message: "Destination is not supported",
	});
});

test("accepts a valid itinerary suggestion", () => {
	const result = ItinerarySuggestionSchema.safeParse(romeFixture);

	assert.equal(result.success, true);

	if (result.success) {
		assert.equal(result.data.days.length, 3);
	}
});

test("accepts the smallest valid itinerary", () => {
	const result = ItinerarySuggestionSchema.safeParse(lisbonFixture);

	assert.equal(result.success, true);

	if (result.success) {
		assert.equal(result.data.days.length, 1);
		assert.equal(result.data.days[0].activities.length, 1);
	}
});
