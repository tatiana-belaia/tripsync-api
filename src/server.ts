import { buildApp } from "./app";
import { db } from "./db";

async function start() {
	const app = await buildApp(db);

	await app.listen({ port: 3001 });
}

start().catch((error) => {
	console.error(error);
	process.exitCode = 1;
});
