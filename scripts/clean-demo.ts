/** npm run demo:clean : same as Settings > Reset demo. No file is read again; zero tokens. See lib/demo/reset.ts. */
import { scriptDb } from "./db";
import { resetDemo } from "@/lib/demo/reset";

resetDemo(scriptDb())
  .then((r) => console.log(`Reset: removed ${r.removedRfx.length} Studio RFx (${r.removedRfx.join(", ") || "none"}), ${r.removedFiles} added files; reopened ${r.reopened} exceptions; ${r.exceptions} exceptions now.`))
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });
