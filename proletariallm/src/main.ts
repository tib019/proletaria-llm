import { parseCliArgs } from "@/client/cli";
import { WORKER_FLAG } from "@/core/firma/process";
import { workerMain } from "@/core/firma/worker";
import { bootApp } from "./core/app/boot";

const [flag, file] = process.argv.slice(2);
if (flag === WORKER_FLAG && file) { await workerMain(file); process.exit(0); }

await bootApp(parseCliArgs(process.argv.slice(2)));
