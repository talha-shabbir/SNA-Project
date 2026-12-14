// Entry point: starts the web API and the background checker.
import express, { type ErrorRequestHandler } from "express";
import { monitorsRouter } from "./routes/monitors";
import { incidentsRouter } from "./routes/incidents";
import { serversRouter } from "./routes/servers";
import { agentRouter } from "./routes/agent";
import { investigationsRouter } from "./routes/investigations";
import { startChecker } from "./checker";

const app = express();
app.use(express.json()); // parse JSON request bodies into req.body

app.get("/api/health", (_req, res) => {
  res.json({ ok: true });
});
app.use("/api/monitors", monitorsRouter);
app.use("/api/incidents", incidentsRouter);
app.use("/api/servers", serversRouter);
app.use("/api/agent", agentRouter);
app.use("/api/investigations", investigationsRouter);

// If any route throws (e.g. database down), answer 500 instead of crashing.
const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  console.error(err);
  res.status(500).json({ error: "Internal server error" });
};
app.use(errorHandler);

const port = Number(process.env.PORT ?? 4000);
app.listen(port, () => {
  console.log(`API listening on http://localhost:${port}`);
  startChecker();
});
