/**
 * Phase 0 smoke test: one tiny call per configured model (max_tokens 10).
 * If a model ID is rejected we stop and report it. We never silently switch models.
 */
import { config } from "dotenv";
import Anthropic from "@anthropic-ai/sdk";

config({ path: ".env.local" });

const roles = {
  ANTHROPIC_MODEL_EXTRACT: process.env.ANTHROPIC_MODEL_EXTRACT,
  ANTHROPIC_MODEL_CHAT: process.env.ANTHROPIC_MODEL_CHAT,
  ANTHROPIC_MODEL_LIGHT: process.env.ANTHROPIC_MODEL_LIGHT,
};

async function main() {
  if (!process.env.ANTHROPIC_API_KEY) {
    console.error("ANTHROPIC_API_KEY is empty in .env.local. Fill it in and re-run `npm run test:models`.");
    process.exit(1);
  }
  const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
  const tested = new Map<string, string>();
  let failed = false;

  for (const [role, model] of Object.entries(roles)) {
    if (!model) {
      console.error(`FAIL  ${role}: not set`);
      failed = true;
      continue;
    }
    if (tested.has(model)) {
      console.log(`OK    ${role} = ${model} (same as ${tested.get(model)})`);
      continue;
    }
    try {
      const res = await client.messages.create({
        model,
        max_tokens: 10,
        output_config: { effort: "low" },
        messages: [{ role: "user", content: "Reply with: ok" }],
      });
      tested.set(model, role);
      console.log(
        `OK    ${role} = ${res.model} · stop=${res.stop_reason} · in=${res.usage.input_tokens} out=${res.usage.output_tokens}`,
      );
    } catch (err) {
      failed = true;
      if (err instanceof Anthropic.NotFoundError) console.error(`FAIL  ${role} = ${model}: model not found (404)`);
      else if (err instanceof Anthropic.BadRequestError) console.error(`FAIL  ${role} = ${model}: rejected (400) ${err.message}`);
      else if (err instanceof Anthropic.AuthenticationError) console.error(`FAIL  ${role}: API key rejected (401)`);
      else if (err instanceof Anthropic.APIError) console.error(`FAIL  ${role} = ${model}: ${err.status} ${err.message}`);
      else throw err;
    }
  }
  if (failed) {
    console.error("\nStopping: at least one model check failed. Not switching models automatically.");
    process.exit(1);
  }
  console.log("\nAll configured models respond.");
}

main();
