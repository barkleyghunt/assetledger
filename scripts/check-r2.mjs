// Checks that the R2 settings in .env.local can reach the bucket. Prints no keys.
//   node --env-file=.env.local scripts/check-r2.mjs
import { AwsClient } from "aws4fetch";

const { R2_ACCOUNT_ID: account, R2_ACCESS_KEY_ID: key, R2_SECRET_ACCESS_KEY: secret, R2_BUCKET: bucket } = process.env;
const missing = Object.entries({ R2_ACCOUNT_ID: account, R2_ACCESS_KEY_ID: key, R2_SECRET_ACCESS_KEY: secret, R2_BUCKET: bucket })
  .filter(([, v]) => !v?.trim()).map(([n]) => n);
if (missing.length) {
  console.error(`Missing in .env.local: ${missing.join(", ")}`);
  process.exit(1);
}
const client = new AwsClient({ accessKeyId: key, secretAccessKey: secret, service: "s3", region: "auto" });
try {
  const res = await client.fetch(`https://${account}.r2.cloudflarestorage.com/${bucket}?list-type=2&max-keys=1`);
  const text = await res.text();
  if (res.ok) console.log(`OK: the keys work and can read the "${bucket}" bucket.`);
  else console.error(`R2 refused (${res.status}): ${text.match(/<Code>([^<]+)/)?.[1] ?? text.slice(0, 200)}`);
  process.exit(res.ok ? 0 : 1);
} catch (error) {
  console.error(`Could not reach R2: ${error.cause?.code ?? error.message}`);
  process.exit(1);
}
