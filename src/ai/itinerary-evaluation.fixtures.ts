import { romeFixture } from "./itinerary-suggestion.fixtures.js";

export const malformedFixture: unknown = {
	...structuredClone(romeFixture),
	days: [
		{
			...romeFixture.days[0],
			activities: [
				{
					...romeFixture.days[0].activities[0],
					position: "first",
				},
			],
		},
	],
};

export const missingFieldFixture: unknown = {
	...structuredClone(romeFixture),
	days: [
		{
			dayNumber: 1,
			activities: [
				{
					...romeFixture.days[0].activities[0],
				},
			],
		},
	],
};

export const duplicateDaysFixture: unknown = {
	...structuredClone(romeFixture),
	days: [
		{
			...romeFixture.days[0],
			dayNumber: 1,
		},
		{
			...romeFixture.days[1],
			dayNumber: 1,
		},
	],
};
