//src/server.ts
import dotenv from "dotenv";
dotenv.config();

import { createServer } from "http";
import app from "./app.js";
import { initializeWebSocket } from "./lib/websocket.js";
import { startScheduler } from "./utils/scheduler.js";

const PORT = process.env.PORT || 3000;

// Create HTTP server for Socket.IO compatibility
const httpServer = createServer(app);

// Initialize WebSocket server
initializeWebSocket(httpServer);

// Start background cleanup scheduler
startScheduler();

httpServer.listen(PORT, () =>
    console.log(`🚀 Server running on http://localhost:${PORT}`)
);