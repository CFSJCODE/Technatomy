import { randomBytes } from "node:crypto";
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL ?? "postgres://technatomy:technatomy@localhost:5432/technatomy_test";
process.env.TECHNATOMY_MASTER_KEY ??= randomBytes(32).toString("base64");
