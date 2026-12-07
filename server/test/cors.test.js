import assert from "node:assert/strict";
import test from "node:test";
import { getAllowedOrigins } from "../src/config/cors.js";

test("CORS origins are read from a comma-separated environment variable", () => {
  const previousOrigins = process.env.CLIENT_ORIGINS;
  process.env.CLIENT_ORIGINS = "https://app.example, https://preview.example ";

  try {
    assert.deepEqual(getAllowedOrigins(), [
      "https://app.example",
      "https://preview.example",
    ]);
  } finally {
    if (previousOrigins === undefined) {
      delete process.env.CLIENT_ORIGINS;
    } else {
      process.env.CLIENT_ORIGINS = previousOrigins;
    }
  }
});

test("CORS defaults to the local Vite origin", () => {
  const previousOrigins = process.env.CLIENT_ORIGINS;
  delete process.env.CLIENT_ORIGINS;

  try {
    assert.deepEqual(getAllowedOrigins(), ["http://localhost:5173"]);
  } finally {
    if (previousOrigins !== undefined) {
      process.env.CLIENT_ORIGINS = previousOrigins;
    }
  }
});
