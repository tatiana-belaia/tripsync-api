import { writeFile } from "node:fs/promises";

import { buildApp } from "./app";
import { db } from "./db";

async function main() {
	const app = await buildApp(db);

	try {
		await app.ready();

		const spec = app.swagger();

		await writeFile("openapi.json", JSON.stringify(spec, null, 2) + "\n");

		console.log("Generated openapi.json");
	} finally {
		await app.close();
		await db.end();
	}
}

main().catch((error) => {
	console.error(error);
	process.exitCode = 1;
});
