import { randomBytes } from "node:crypto";
import { writeFile } from "node:fs/promises";
try {
  await writeFile(
    ".env.local",
    "SIGNUP_INVITE=" + randomBytes(32).toString("hex") + "\n",
    { flag: "wx", mode: 0o600 },
  );
  console.log(
    "Created local test code. Copy the value after SIGNUP_INVITE= from .env.local for local signup only.",
  );
} catch (e) {
  if (e.code !== "EEXIST") throw e;
  console.log(
    "Kept existing .env.local. Verify SIGNUP_INVITE before registering.",
  );
}
