const { app } = require("electron");
const { writeFileSync } = require("node:fs");
if (process.platform === "darwin") app.setActivationPolicy("prohibited");
writeFileSync(process.argv.at(-1), String(process.hrtime.bigint() / 1000000n));
app.exit(0);
