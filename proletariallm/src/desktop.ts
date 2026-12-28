import { showError } from "@/client/desktop/system";
import { runDesktop } from "@/client/desktop";
import { WORKER_FLAG } from "@/core/firma/process";
import { workerMain } from "@/core/firma/worker";

process.env.PROLETARIA_APP = "1";
const [flag, file] = process.argv.slice(2);
if (flag === WORKER_FLAG && file) { await workerMain(file); process.exit(0); }
try { await runDesktop(process.argv.slice(2)); }
catch (error) { await showError(error instanceof Error ? error.message : String(error)); process.exit(1); }
process.exit(0);
